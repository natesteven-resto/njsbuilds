'use server'

/**
 * Money — everything the owner can change, as server actions.
 *
 * Every action starts with requireOwner(): it confirms the session with the
 * auth server and refuses anyone who is not the owner. In sample mode all of
 * them answer with a friendly "this is sample data" message and change nothing.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { runAudit } from '@/lib/money/audit'
import { NotAllowed, moneyAuthClient, requireOwner } from '@/lib/money/auth'
import { isCategoryId } from '@/lib/money/categories'
import { getMoneyDb } from '@/lib/money/config'
import { open, seal } from '@/lib/money/crypto'
import {
  addManualAccount, closeReview, deleteManualAccount, loadProfile, moneyDb, patchAccount, saveProfile,
  setTxnCategory, setTxnNote, upsertRule,
} from '@/lib/money/db'
import { createLinkToken, exchangePublicToken, removeItem } from '@/lib/money/plaid'
import { describeSync, syncAll } from '@/lib/money/sync'
import { type CategoryId, DEFAULT_PROFILE } from '@/lib/money/types'

export type Result<T = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string }

async function act<T extends object>(fn: () => Promise<({ message?: string } & T) | void>): Promise<Result<T>> {
  try {
    await requireOwner()
    const out = await fn()
    revalidatePath('/money', 'layout')
    return { ok: true, ...(out ?? {}) } as Result<T>
  } catch (e) {
    if (e instanceof NotAllowed) return { ok: false, error: e.message }
    console.error('[money] action failed', e instanceof Error ? e.message : e)
    return { ok: false, error: e instanceof z.ZodError ? 'That entry is not valid. Check the numbers and try again.' : 'That did not work. Try again in a moment.' }
  }
}

const id = z.string().uuid()
const category = z.string().refine(isCategoryId)
const money = z.coerce.number().finite().min(0).max(100_000_000)
const optMoney = z.union([z.literal(''), z.null(), money]).transform((v) => (v === '' || v == null ? null : v))
const optPct = z.union([z.literal(''), z.null(), z.coerce.number().min(0).max(100)]).transform((v) => (v === '' || v == null ? null : v))
const optDate = z.union([z.literal(''), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).transform((v) => v || null)

// ─── "What's this?" ───────────────────────────────────────────────────────

const Answer = z.object({
  reviewId: id,
  answer: z.string().trim().max(300),
  category: category.optional(),
  verdict: z.enum(['keep', 'cut', 'cancelled']).optional(),
  /** Stop asking about this merchant. */
  quiet: z.boolean().optional(),
})

export async function answerReview(input: z.input<typeof Answer>): Promise<Result> {
  return act(async () => {
    const a = Answer.parse(input)
    const row = await closeReview(a.reviewId, 'answered', a.answer || 'Reviewed')
    if (!row) return
    const { data: txn } = await moneyDb().from('money_transactions').select('id, merchant, merchant_key').eq('id', row.txn_id).maybeSingle()
    if (!txn) return
    if (a.category) await setTxnCategory(txn.id, a.category as CategoryId)
    if (a.category || a.verdict || a.quiet) {
      await upsertRule(txn.merchant_key, {
        ...(a.category ? { category: a.category as CategoryId } : {}),
        ...(a.verdict ? { verdict: a.verdict } : {}),
        ...(a.quiet ? { quiet: true } : {}),
        label: txn.merchant,
      })
    }
  })
}

export async function dismissReview(reviewId: string): Promise<Result> {
  return act(async () => { await closeReview(id.parse(reviewId), 'dismissed', null) })
}

// ─── Merchants and transactions ───────────────────────────────────────────

export async function setVerdict(key: string, label: string, verdict: 'keep' | 'cut' | 'cancelled' | null): Promise<Result> {
  return act(async () => {
    const k = z.string().min(1).max(120).parse(key)
    await upsertRule(k, { verdict: z.enum(['keep', 'cut', 'cancelled']).nullable().parse(verdict), label: z.string().max(120).parse(label) })
  })
}

export async function recategorize(txnId: string, cat: string, wholeMerchant: boolean): Promise<Result> {
  return act(async () => {
    const c = category.parse(cat) as CategoryId
    const t = id.parse(txnId)
    await setTxnCategory(t, c)
    if (wholeMerchant) {
      const { data: txn } = await moneyDb().from('money_transactions').select('merchant, merchant_key').eq('id', t).maybeSingle()
      if (txn) await upsertRule(txn.merchant_key, { category: c, label: txn.merchant })
    }
  })
}

export async function saveNote(txnId: string, note: string): Promise<Result> {
  return act(async () => { await setTxnNote(id.parse(txnId), z.string().trim().max(300).parse(note) || null) })
}

// ─── Settings ─────────────────────────────────────────────────────────────

const ProfileForm = z.object({
  bufferTarget: optMoney,
  extraDebtMonthly: optMoney,
  strategy: z.enum(['recommended', 'avalanche', 'snowball']),
  scope: z.enum(['cards', 'all']),
  employerMatchPct: optPct,
  retirementContribPct: optPct,
  occupation: z.string().trim().max(120),
  goals: z.string().trim().max(600),
  notes: z.string().trim().max(1500),
  reportEmail: z.union([z.literal(''), z.string().trim().email().max(200)]),
})

export async function saveSettings(input: z.input<typeof ProfileForm>): Promise<Result> {
  return act(async () => {
    await saveProfile({ ...DEFAULT_PROFILE, ...ProfileForm.parse(input) })
    return { message: 'Saved. Every page now uses these numbers.' }
  })
}

/** Adopt a payoff choice made on the Debt destroyer page. */
export async function savePayoffChoice(extraDebtMonthly: number | null, strategy: 'recommended' | 'avalanche' | 'snowball'): Promise<Result> {
  return act(async () => {
    const extra = extraDebtMonthly == null ? null : money.parse(extraDebtMonthly)
    const s = z.enum(['recommended', 'avalanche', 'snowball']).parse(strategy)
    await saveProfile({ ...(await loadProfile()), extraDebtMonthly: extra, strategy: s })
    return { message: extra == null ? 'Back to the automatic plan.' : 'Saved as your plan. Every page now uses it.' }
  })
}

// ─── Accounts ─────────────────────────────────────────────────────────────

const AccountForm = z.object({
  apr: optPct,
  minPayment: optMoney,
  creditLimit: optMoney,
  promoApr: optPct,
  promoEnds: optDate,
  dueDate: optDate,
  hidden: z.boolean(),
  /** Only used for accounts typed in by hand. */
  balance: optMoney,
})

export async function updateAccount(accountId: string, input: z.input<typeof AccountForm>): Promise<Result> {
  return act(async () => {
    const a = AccountForm.parse(input)
    const acct = id.parse(accountId)
    const { data: row } = await moneyDb().from('money_accounts').select('is_manual').eq('id', acct).maybeSingle()
    await patchAccount(acct, {
      apr: a.apr, minPayment: a.minPayment, creditLimit: a.creditLimit, promoApr: a.promoApr,
      promoEnds: a.promoEnds, dueDate: a.dueDate, hidden: a.hidden,
      ...(row?.is_manual && a.balance != null ? { balance: a.balance } : {}),
    })
    return { message: 'Saved.' }
  })
}

const NewAccount = z.object({
  name: z.string().trim().min(1).max(80),
  institution: z.string().trim().max(80),
  type: z.enum(['depository', 'credit', 'loan', 'investment']),
  balance: money,
  apr: optPct,
  minPayment: optMoney,
  creditLimit: optMoney,
})

export async function addAccount(input: z.input<typeof NewAccount>): Promise<Result> {
  return act(async () => {
    const a = NewAccount.parse(input)
    await addManualAccount({ ...a, subtype: null })
    return { message: `${a.name} added.` }
  })
}

export async function removeAccount(accountId: string): Promise<Result> {
  return act(async () => { await deleteManualAccount(id.parse(accountId)) })
}

// ─── Banks ────────────────────────────────────────────────────────────────

/** A one-time token that opens the bank's connection window. Pass a connection id to repair it. */
export async function startBankLink(repairItemId?: string): Promise<Result<{ token: string }>> {
  return act(async () => {
    if (!repairItemId) return { token: await createLinkToken() }
    const { data } = await moneyDb().from('money_items').select('access_token_enc').eq('id', id.parse(repairItemId)).maybeSingle()
    if (!data) throw new Error('Unknown connection')
    return { token: await createLinkToken(open(data.access_token_enc)) }
  })
}

const Linked = z.object({
  publicToken: z.string().min(10).max(400),
  institutionId: z.string().max(80).nullable(),
  institutionName: z.string().trim().max(120).nullable(),
})

export async function finishBankLink(input: z.input<typeof Linked>): Promise<Result> {
  return act(async () => {
    const l = Linked.parse(input)
    const { accessToken, itemId } = await exchangePublicToken(l.publicToken)
    const { error } = await moneyDb().from('money_items').upsert({
      provider_item_id: itemId,
      access_token_enc: seal(accessToken),
      institution_id: l.institutionId,
      institution_name: l.institutionName || 'Bank',
      status: 'ok',
      error_code: null,
    }, { onConflict: 'provider_item_id' })
    if (error) throw new Error(error.message)
    const r = await syncAll(itemId)
    return {
      message: r.added
        ? `Connected. ${describeSync(r)}.`
        : 'Connected. The bank is still sending history; it usually lands within a few minutes.',
    }
  })
}

export async function bankRepaired(itemId: string): Promise<Result> {
  return act(async () => {
    const { data } = await moneyDb().from('money_items').update({ status: 'ok', error_code: null }).eq('id', id.parse(itemId)).select('provider_item_id').maybeSingle()
    if (data) await syncAll(data.provider_item_id)
    return { message: 'Reconnected.' }
  })
}

/** Cuts the connection at the bank provider, then deletes that bank's accounts and transactions here. */
export async function disconnectBank(itemId: string): Promise<Result> {
  return act(async () => {
    const db = moneyDb()
    const { data } = await db.from('money_items').select('access_token_enc').eq('id', id.parse(itemId)).maybeSingle()
    if (!data) return
    try {
      await removeItem(open(data.access_token_enc))
    } catch (e) {
      console.error('[money] provider-side disconnect failed', e instanceof Error ? e.message : e)
    }
    const { error } = await db.from('money_items').delete().eq('id', itemId)
    if (error) throw new Error(error.message)
    return { message: 'Disconnected and removed.' }
  })
}

export async function syncNow(): Promise<Result> {
  return act(async () => {
    const r = await syncAll()
    return { message: r.items ? `Up to date. ${describeSync(r)}.` : 'No banks are connected yet.' }
  })
}

export async function auditNow(): Promise<Result> {
  return act(async () => {
    const out = await runAudit('manual')
    return { message: out.usedAi ? 'New report ready.' : `New report ready, written without the AI this time (${out.note}).` }
  })
}

// ─── Sign-in ──────────────────────────────────────────────────────────────

const WRONG = 'That email and password do not match.'

export async function signIn(email: string, password: string): Promise<Result<{ next: 'done' | 'code' }>> {
  const cfg = getMoneyDb()
  if (!cfg) return { ok: false, error: 'Sign-in is not set up yet.' }
  try {
    // The same answer for a wrong email and a wrong password.
    if (email.trim().toLowerCase() !== cfg.ownerEmail || !password) {
      await new Promise((r) => setTimeout(r, 600))
      return { ok: false, error: WRONG }
    }
    const supabase = await moneyAuthClient()
    const { error } = await supabase.auth.signInWithPassword({ email: cfg.ownerEmail, password })
    if (error) return { ok: false, error: error.status === 429 ? 'Too many tries. Wait a minute and try again.' : WRONG }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    return { ok: true, next: aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2' ? 'code' : 'done' }
  } catch {
    return { ok: false, error: 'Sign-in is unavailable right now.' }
  }
}

const code6 = z.string().trim().regex(/^\d{6}$/)

export async function verifyCode(code: string): Promise<Result> {
  try {
    const supabase = await moneyAuthClient()
    const { data } = await supabase.auth.mfa.listFactors()
    const factor = data?.totp?.[0]
    if (!factor) return { ok: false, error: 'No authenticator is set up for this account.' }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code6.parse(code) })
    return error ? { ok: false, error: 'That code is not right. Use the newest one in your app.' } : { ok: true }
  } catch {
    return { ok: false, error: 'That code is not right. Use the newest one in your app.' }
  }
}

export async function signOut(): Promise<Result> {
  if (!getMoneyDb()) return { ok: true }
  const supabase = await moneyAuthClient()
  await supabase.auth.signOut()
  return { ok: true }
}

/** Start adding an authenticator app: returns a QR code to scan. */
export async function startAuthenticator(): Promise<Result<{ factorId: string; qr: string; secret: string }>> {
  return act(async () => {
    const supabase = await moneyAuthClient()
    const { data: existing } = await supabase.auth.mfa.listFactors()
    for (const f of existing?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Money ${Date.now()}` })
    if (error || !data) throw new Error(error?.message ?? 'enroll failed')
    return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
  })
}

export async function confirmAuthenticator(factorId: string, code: string): Promise<Result> {
  return act(async () => {
    const supabase = await moneyAuthClient()
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id.parse(factorId), code: code6.parse(code) })
    if (error) throw new Error(error.message)
    return { message: 'Authenticator is on. You will be asked for a code each time you sign in.' }
  })
}
