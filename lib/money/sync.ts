/**
 * Money — pull new data from the banks into the database. Server only.
 *
 * Called from: the daily scheduled job, the bank's "new data" webhook, the
 * Monday audit, and the owner pressing "Sync now". Every write is an upsert
 * keyed on the bank's own ids, so running it twice changes nothing.
 */

import 'server-only'

import { analyze } from './analyze'
import { fromBankCategory, refineCategory } from './categories'
import { getPlaid, moneyTz } from './config'
import { open } from './crypto'
import { addNotification, loadLiveSnapshot, moneyDb, recordHistory } from './db'
import { emailQuestions, recipient } from './notify'
import { type Liabilities, type PlaidAccount, type PlaidTxn, PlaidError, getAccounts, getLiabilities, syncPage } from './plaid'
import { generateReviews } from './reviews'
import type { Account } from './types'
import { merchantKey, titleCase, todayIn } from './util'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

export interface SyncResult {
  items: number
  added: number
  changed: number
  removed: number
  newQuestions: number
  problems: string[]
}

const chunk = <T,>(xs: T[], n: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

function accountType(t: string): Account['type'] {
  if (t === 'depository' || t === 'credit' || t === 'loan') return t
  if (t === 'investment' || t === 'brokerage') return 'investment'
  return 'other'
}

async function saveAccounts(item: Row, accounts: PlaidAccount[]): Promise<Map<string, string>> {
  const db = moneyDb()
  const { data: existing, error } = await db.from('money_accounts').select('id, provider_account_id').eq('item_id', item.id)
  if (error) throw new Error(`load accounts: ${error.message}`)
  const ids = new Map<string, string>((existing ?? []).map((r: Row) => [r.provider_account_id, r.id]))
  const now = new Date().toISOString()
  for (const a of accounts) {
    const live: Row = { balance: a.balances.current ?? 0, available: a.balances.available, mask: a.mask, updated_at: now }
    if (a.balances.limit != null) live.credit_limit = a.balances.limit
    const id = ids.get(a.account_id)
    if (id) {
      const { error: e } = await db.from('money_accounts').update(live).eq('id', id)
      if (e) throw new Error(`update account: ${e.message}`)
    } else {
      const { data, error: e } = await db.from('money_accounts').insert({
        ...live,
        item_id: item.id,
        provider_account_id: a.account_id,
        institution: item.institution_name,
        name: a.official_name || a.name,
        type: accountType(a.type),
        subtype: a.subtype,
      }).select('id').single()
      if (e) throw new Error(`add account: ${e.message}`)
      ids.set(a.account_id, data.id)
    }
  }
  return ids
}

/** Rates, minimums and due dates. A rate the owner typed in by hand is never overwritten. */
async function saveLiabilities(ids: Map<string, string>, l: Liabilities): Promise<void> {
  const db = moneyDb()
  const apply = async (providerId: string | null, apr: number | null, rest: Row) => {
    const id = providerId ? ids.get(providerId) : undefined
    if (!id) return
    const row: Row = {}
    for (const [k, v] of Object.entries(rest)) if (v != null) row[k] = v
    if (Object.keys(row).length) await db.from('money_accounts').update(row).eq('id', id)
    if (apr != null) await db.from('money_accounts').update({ apr, apr_source: 'bank' }).eq('id', id).or('apr_source.is.null,apr_source.eq.bank')
  }
  for (const c of l.credit ?? []) {
    const purchase = c.aprs.find((a) => a.apr_type === 'purchase_apr')
    const apr = purchase?.apr_percentage ?? (c.aprs.length ? Math.max(...c.aprs.map((a) => a.apr_percentage)) : null)
    await apply(c.account_id, apr, { min_payment: c.minimum_payment_amount, statement_balance: c.last_statement_balance, due_date: c.next_payment_due_date })
  }
  for (const s of l.student ?? []) {
    await apply(s.account_id, s.interest_rate_percentage, { min_payment: s.minimum_payment_amount, due_date: s.next_payment_due_date })
  }
  for (const m of l.mortgage ?? []) {
    await apply(m.account_id, m.interest_rate?.percentage ?? null, { min_payment: m.next_monthly_payment, due_date: m.next_payment_due_date })
  }
}

async function saveTransactions(
  txns: PlaidTxn[], ids: Map<string, string>, rules: Map<string, string>,
): Promise<void> {
  if (!txns.length) return
  const db = moneyDb()

  // What the owner (or a rule) already decided about these rows must survive a bank update.
  const lookups = [...new Set(txns.flatMap((t) => [t.transaction_id, t.pending_transaction_id].filter(Boolean) as string[]))]
  const known = new Map<string, Row>()
  for (const part of chunk(lookups, 150)) {
    const { data, error } = await db.from('money_transactions')
      .select('provider_txn_id, category, category_source, note').in('provider_txn_id', part)
    if (error) throw new Error(`load existing transactions: ${error.message}`)
    for (const r of data ?? []) known.set(r.provider_txn_id, r)
  }

  const rows: Row[] = []
  for (const t of txns) {
    const accountId = ids.get(t.account_id)
    // Stop rather than skip: the sync position is saved only after this succeeds,
    // so nothing is lost and the next run tries again.
    if (!accountId) throw new Error('a transaction arrived for an account the bank did not list')
    const display = t.merchant_name || titleCase(t.name)
    const key = merchantKey(t.merchant_name || t.name)
    const prior = known.get(t.transaction_id) ?? (t.pending_transaction_id ? known.get(t.pending_transaction_id) : undefined)
    const decided = prior && prior.category_source !== 'auto'
    const ruled = rules.get(key)
    const auto = refineCategory(
      fromBankCategory(t.personal_finance_category?.primary ?? null, t.personal_finance_category?.detailed ?? null, t.amount),
      key, t.name,
    )
    rows.push({
      account_id: accountId,
      provider_txn_id: t.transaction_id,
      date: t.date,
      amount: t.amount,
      name: t.original_description || t.name,
      merchant: display,
      merchant_key: key,
      category: decided ? prior.category : ruled ?? auto,
      category_source: decided ? prior.category_source : ruled ? 'rule' : 'auto',
      pending: t.pending,
      note: prior?.note ?? null,
    })
  }
  for (const part of chunk(rows, 400)) {
    const { error } = await db.from('money_transactions').upsert(part, { onConflict: 'provider_txn_id' })
    if (error) throw new Error(`save transactions: ${error.message}`)
  }
}

async function syncItem(item: Row, rules: Map<string, string>): Promise<{ added: number; changed: number; removed: number }> {
  const db = moneyDb()
  const token = open(item.access_token_enc)

  for (let attempt = 0; ; attempt++) {
    try {
      // Collect every page before writing, and save the cursor last, so a
      // failure part-way through repeats the whole update instead of losing a piece.
      let cursor: string | null = item.sync_cursor
      const added: PlaidTxn[] = [], modified: PlaidTxn[] = [], removed: string[] = []
      // A page lists only the accounts that had transactions in it, so pages are
      // merged, and the full list (with today's balances) is laid over the top.
      const accounts = new Map<string, PlaidAccount>()
      for (;;) {
        const page = await syncPage(token, cursor)
        added.push(...page.added)
        modified.push(...page.modified)
        removed.push(...page.removed.map((r) => r.transaction_id))
        for (const acct of page.accounts ?? []) accounts.set(acct.account_id, acct)
        cursor = page.next_cursor
        if (!page.has_more) break
      }
      for (const acct of await getAccounts(token)) accounts.set(acct.account_id, acct)

      const ids = await saveAccounts(item, [...accounts.values()])
      await saveTransactions([...added, ...modified], ids, rules)
      for (const part of chunk(removed, 150)) {
        const { error } = await db.from('money_transactions').delete().in('provider_txn_id', part)
        if (error) throw new Error(`remove transactions: ${error.message}`)
      }
      const liabilities = await getLiabilities(token)
      if (liabilities) await saveLiabilities(ids, liabilities)

      // An "expiring soon" warning from the bank stays up even though this sync
      // worked; only reconnecting clears it.
      const warned = item.status === 'login_required' && (item.error_code === 'PENDING_EXPIRATION' || item.error_code === 'PENDING_DISCONNECT')
      const { error: saveError } = await db.from('money_items').update({
        sync_cursor: cursor, last_synced_at: new Date().toISOString(), ...(warned ? {} : { status: 'ok', error_code: null }),
      }).eq('id', item.id)
      if (saveError) throw new Error(`save sync position: ${saveError.message}`)
      return { added: added.length, changed: modified.length, removed: removed.length }
    } catch (e) {
      if (e instanceof PlaidError && e.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && attempt < 2) continue
      throw e
    }
  }
}

/** Record today's totals, and turn anything odd in the new data into a "What's this?" question. */
export async function afterSync(): Promise<number> {
  const db = moneyDb()
  const asOf = todayIn(moneyTz())
  const snap = await loadLiveSnapshot(asOf)
  if (!snap.accounts.length) return 0
  const a = analyze(snap)
  await recordHistory({ date: asOf, debt: a.cardDebt, cash: a.cash, invested: a.invested })

  const fresh = generateReviews(snap.transactions, a.streams, snap.rules, snap.reviews, asOf)
  if (!fresh.length) return 0
  const { data, error } = await db.from('money_reviews')
    .upsert(fresh.map((r) => ({ txn_id: r.txnId, reason: r.reason, question: r.question, detail: r.detail })), { onConflict: 'txn_id', ignoreDuplicates: true })
    .select('id, question')
  if (error) throw new Error(`save questions: ${error.message}`)
  for (const r of data ?? []) await addNotification({ kind: 'review', title: r.question, href: '/money/inbox' })
  return data?.length ?? 0
}

export async function syncAll(onlyProviderItemId?: string): Promise<SyncResult> {
  const out: SyncResult = { items: 0, added: 0, changed: 0, removed: 0, newQuestions: 0, problems: [] }
  if (!getPlaid()) return out
  const db = moneyDb()
  let q = db.from('money_items').select('*')
  if (onlyProviderItemId) q = q.eq('provider_item_id', onlyProviderItemId)
  const { data: items, error } = await q
  if (error) throw new Error(`load connections: ${error.message}`)
  const { data: ruleRows } = await db.from('money_rules').select('merchant_key, category').not('category', 'is', null)
  const rules = new Map<string, string>((ruleRows ?? []).map((r: Row) => [r.merchant_key, r.category]))

  for (const item of items ?? []) {
    try {
      const r = await syncItem(item, rules)
      out.items++
      out.added += r.added
      out.changed += r.changed
      out.removed += r.removed
    } catch (e) {
      const code = e instanceof PlaidError ? e.code : 'ERROR'
      const needsLogin = code === 'ITEM_LOGIN_REQUIRED' || code === 'PENDING_EXPIRATION' || code === 'PENDING_DISCONNECT'
      await db.from('money_items').update({ status: needsLogin ? 'login_required' : 'error', error_code: code }).eq('id', item.id)
      if (needsLogin && item.status !== 'login_required') {
        await addNotification({
          kind: 'connection',
          title: `${item.institution_name} needs you to sign in again`,
          body: 'Until you reconnect it, its balances and transactions stop updating.',
          href: '/money/accounts',
        })
      }
      out.problems.push(`${item.institution_name}: ${needsLogin ? 'needs you to sign in again' : 'could not be reached'}`)
      console.error('[money] sync failed', item.institution_name, code, e instanceof Error ? e.message : e)
    }
  }
  out.newQuestions = await afterSync()
  return out
}

/** Email any "What's this?" questions that have not been sent yet, as one message. */
export async function emailNewQuestions(): Promise<number> {
  const db = moneyDb()
  const { data } = await db.from('money_notifications').select('id, title').eq('kind', 'review').is('emailed_at', null).order('created_at').limit(20)
  if (!data?.length) return 0
  const { data: profile } = await db.from('money_profile').select('data').eq('id', 1).maybeSingle()
  const sent = await emailQuestions(recipient(String(profile?.data?.reportEmail ?? '')), data.map((r: Row) => r.title))
  // Marked either way, so a missing email setup does not build an endless backlog.
  await db.from('money_notifications').update({ emailed_at: new Date().toISOString() }).in('id', data.map((r: Row) => r.id))
  return sent ? data.length : 0
}

/** One line for the owner about what a sync did. */
export function describeSync(r: SyncResult): string {
  const parts = [`${r.added} new transaction${r.added === 1 ? '' : 's'}`]
  if (r.newQuestions) parts.push(`${r.newQuestions} new question${r.newQuestions === 1 ? '' : 's'}`)
  if (r.problems.length) parts.push(r.problems.join('; '))
  return parts.join(', ')
}
