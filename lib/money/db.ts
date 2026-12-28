/**
 * Money — database access. Server only.
 *
 * Every table is locked to the service role (see supabase/money/001_init.sql),
 * so this file is the only door to the data. Callers must have verified the
 * owner's session first (lib/money/auth.ts) or be a verified webhook / cron.
 */

import 'server-only'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { isCategoryId } from './categories'
import { getMoneyDb } from './config'
import {
  type Account, type AuditRecord, type AuditReport, type BalancePoint, type CategoryId, type ItemSummary,
  type Profile, type Review, type Rule, type Snapshot, type Txn, type Verdict, DEFAULT_PROFILE,
} from './types'
import { addDays } from './util'

let client: SupabaseClient | null = null

export function moneyDb(): SupabaseClient {
  const cfg = getMoneyDb()
  if (!cfg) throw new Error('Money database is not configured')
  client ??= createClient(cfg.url, cfg.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  return client
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

const num = (v: unknown): number => (v == null ? 0 : Number(v))
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v))

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return res.data as T
}

export const toAccount = (r: Row): Account => ({
  id: r.id,
  itemId: r.item_id,
  institution: r.institution ?? '',
  name: r.name,
  mask: r.mask,
  type: r.type,
  subtype: r.subtype,
  balance: num(r.balance),
  available: numOrNull(r.available),
  creditLimit: numOrNull(r.credit_limit),
  apr: numOrNull(r.apr),
  aprSource: r.apr_source,
  minPayment: numOrNull(r.min_payment),
  statementBalance: numOrNull(r.statement_balance),
  dueDate: r.due_date,
  promoApr: numOrNull(r.promo_apr),
  promoEnds: r.promo_ends,
  isManual: !!r.is_manual,
  hidden: !!r.hidden,
  updatedAt: r.updated_at,
})

export const toTxn = (r: Row): Txn => ({
  id: r.id,
  accountId: r.account_id,
  date: r.date,
  amount: num(r.amount),
  name: r.name,
  merchant: r.merchant,
  merchantKey: r.merchant_key,
  category: isCategoryId(r.category) ? r.category : 'other',
  categorySource: r.category_source,
  pending: !!r.pending,
  note: r.note,
})

const toRule = (r: Row): Rule => ({
  merchantKey: r.merchant_key,
  category: r.category && isCategoryId(r.category) ? r.category : null,
  verdict: r.verdict,
  label: r.label,
  quiet: !!r.quiet,
})

const toReview = (r: Row): Review => ({
  id: r.id,
  txnId: r.txn_id,
  reason: r.reason,
  question: r.question,
  detail: r.detail ?? '',
  status: r.status,
  answer: r.answer,
  createdAt: r.created_at,
})

const toAudit = (r: Row): AuditRecord => ({
  id: r.id,
  kind: r.kind,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  createdAt: r.created_at,
  status: r.status,
  model: r.model,
  report: (r.report as AuditReport | null) ?? null,
  error: r.error,
})

/** All transactions on or after `since`. Paged because the API returns at most 1,000 rows a call. */
async function loadTransactions(db: SupabaseClient, since: string): Promise<Txn[]> {
  const out: Txn[] = []
  const page = 1000
  for (let from = 0; ; from += page) {
    const rows = check<Row[]>(
      await db.from('money_transactions').select('*').gte('date', since)
        .order('date', { ascending: false }).order('id', { ascending: true }).range(from, from + page - 1),
      'load transactions',
    )
    out.push(...rows.map(toTxn))
    if (rows.length < page) return out
  }
}

export async function loadLiveSnapshot(asOf: string): Promise<Snapshot> {
  const db = moneyDb()
  const since = addDays(asOf, -430)
  const [accounts, items, rules, reviews, profile, history, audits, transactions] = await Promise.all([
    db.from('money_accounts').select('*').order('type').order('name'),
    db.from('money_items').select('id, institution_name, status, last_synced_at').order('created_at'),
    db.from('money_rules').select('*'),
    db.from('money_reviews').select('*').order('created_at', { ascending: false }).limit(300),
    db.from('money_profile').select('data').eq('id', 1).maybeSingle(),
    db.from('money_history').select('*').gte('date', since).order('date'),
    db.from('money_audits').select('id, kind, period_start, period_end, created_at, status, model, report, error')
      .order('created_at', { ascending: false }).limit(12),
    loadTransactions(db, since),
  ])
  const accts = check<Row[]>(accounts, 'load accounts').map(toAccount)
  const stored = (check<Row | null>(profile, 'load profile')?.data ?? {}) as Partial<Profile>
  return {
    mode: 'live',
    asOf,
    accounts: accts,
    transactions,
    rules: check<Row[]>(rules, 'load rules').map(toRule),
    reviews: check<Row[]>(reviews, 'load reviews').map(toReview),
    profile: { ...DEFAULT_PROFILE, ...stored },
    items: check<Row[]>(items, 'load connections').map((r): ItemSummary => ({
      id: r.id,
      institution: r.institution_name,
      status: r.status,
      lastSyncedAt: r.last_synced_at,
      accountCount: accts.filter((a) => a.itemId === r.id).length,
    })),
    history: check<Row[]>(history, 'load history').map((r): BalancePoint => ({
      date: r.date, debt: num(r.debt), cash: num(r.cash), invested: num(r.invested),
    })),
    audits: check<Row[]>(audits, 'load audits').map(toAudit),
  }
}

// ─── Writes ───────────────────────────────────────────────────────────────

export async function loadProfile(): Promise<Profile> {
  const row = check<Row | null>(await moneyDb().from('money_profile').select('data').eq('id', 1).maybeSingle(), 'load profile')
  return { ...DEFAULT_PROFILE, ...((row?.data ?? {}) as Partial<Profile>) }
}

export async function saveProfile(p: Profile): Promise<void> {
  check(await moneyDb().from('money_profile').upsert({ id: 1, data: p, updated_at: new Date().toISOString() }), 'save profile')
}

export interface RulePatch {
  category?: CategoryId | null
  verdict?: Verdict | null
  label?: string | null
  quiet?: boolean
}

/** Remember something about a merchant, merging with what is already known. */
export async function upsertRule(merchantKey: string, patch: RulePatch): Promise<void> {
  const db = moneyDb()
  const cur = check<Row | null>(await db.from('money_rules').select('*').eq('merchant_key', merchantKey).maybeSingle(), 'load rule')
  const next = {
    merchant_key: merchantKey,
    category: patch.category !== undefined ? patch.category : cur?.category ?? null,
    verdict: patch.verdict !== undefined ? patch.verdict : cur?.verdict ?? null,
    label: patch.label !== undefined ? patch.label : cur?.label ?? null,
    quiet: patch.quiet !== undefined ? patch.quiet : cur?.quiet ?? false,
    updated_at: new Date().toISOString(),
  }
  check(await db.from('money_rules').upsert(next), 'save rule')
  // A category the owner chose applies to that merchant's past transactions too.
  if (patch.category) {
    check(
      await db.from('money_transactions').update({ category: patch.category, category_source: 'rule' })
        .eq('merchant_key', merchantKey).neq('category_source', 'user'),
      'recategorize merchant',
    )
  }
}

export async function setTxnCategory(txnId: string, category: CategoryId): Promise<void> {
  check(await moneyDb().from('money_transactions').update({ category, category_source: 'user' }).eq('id', txnId), 'set category')
}

export async function setTxnNote(txnId: string, note: string | null): Promise<void> {
  check(await moneyDb().from('money_transactions').update({ note }).eq('id', txnId), 'save note')
}

export async function closeReview(id: string, status: 'answered' | 'dismissed', answer: string | null): Promise<Row | null> {
  return check<Row | null>(
    await moneyDb().from('money_reviews')
      .update({ status, answer, answered_at: new Date().toISOString() })
      .eq('id', id).select('id, txn_id').maybeSingle(),
    'close review',
  )
}

export interface AccountPatch {
  name?: string
  balance?: number
  creditLimit?: number | null
  apr?: number | null
  minPayment?: number | null
  dueDate?: string | null
  promoApr?: number | null
  promoEnds?: string | null
  hidden?: boolean
}

export async function patchAccount(id: string, p: AccountPatch): Promise<void> {
  const row: Row = { updated_at: new Date().toISOString() }
  if (p.name !== undefined) row.name = p.name
  if (p.balance !== undefined) row.balance = p.balance
  if (p.creditLimit !== undefined) row.credit_limit = p.creditLimit
  if (p.apr !== undefined) {
    // Only a rate the owner actually changed is marked as theirs. Saving the
    // form untouched must not stop the bank's rate from updating later.
    const { data } = await moneyDb().from('money_accounts').select('apr').eq('id', id).maybeSingle()
    const before = data?.apr == null ? null : Number(data.apr)
    const same = before == null || p.apr == null ? before === p.apr : Math.abs(before - p.apr) < 0.0005
    if (!same) { row.apr = p.apr; row.apr_source = p.apr == null ? null : 'manual' }
  }
  if (p.minPayment !== undefined) row.min_payment = p.minPayment
  if (p.dueDate !== undefined) row.due_date = p.dueDate
  if (p.promoApr !== undefined) row.promo_apr = p.promoApr
  if (p.promoEnds !== undefined) row.promo_ends = p.promoEnds
  if (p.hidden !== undefined) row.hidden = p.hidden
  check(await moneyDb().from('money_accounts').update(row).eq('id', id), 'update account')
}

export async function addManualAccount(a: {
  name: string; institution: string; type: Account['type']; subtype: string | null
  balance: number; apr: number | null; minPayment: number | null; creditLimit: number | null
}): Promise<void> {
  check(
    await moneyDb().from('money_accounts').insert({
      name: a.name, institution: a.institution, type: a.type, subtype: a.subtype, balance: a.balance,
      apr: a.apr, apr_source: a.apr == null ? null : 'manual', min_payment: a.minPayment,
      credit_limit: a.creditLimit, is_manual: true,
    }),
    'add account',
  )
}

/** Only accounts typed in by hand can be deleted here; connected ones go with their connection. */
export async function deleteManualAccount(id: string): Promise<void> {
  check(await moneyDb().from('money_accounts').delete().eq('id', id).eq('is_manual', true), 'delete account')
}

export async function recordHistory(p: BalancePoint): Promise<void> {
  check(await moneyDb().from('money_history').upsert(p), 'record history')
}

export async function insertAudit(a: {
  kind: 'weekly' | 'manual'; periodStart: string; periodEnd: string; status: 'ok' | 'failed'
  model: string | null; facts: unknown; report: AuditReport | null; error: string | null
}): Promise<string> {
  const row = check<Row>(
    await moneyDb().from('money_audits').insert({
      kind: a.kind, period_start: a.periodStart, period_end: a.periodEnd, status: a.status,
      model: a.model, facts: a.facts, report: a.report, error: a.error,
    }).select('id').single(),
    'save audit',
  )
  return row.id
}

export async function addNotification(n: { kind: string; title: string; body?: string; href?: string }): Promise<void> {
  check(await moneyDb().from('money_notifications').insert({ kind: n.kind, title: n.title, body: n.body ?? '', href: n.href ?? null }), 'add notification')
}
