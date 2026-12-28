'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState, useTransition } from 'react'

import { ActionButton, useToast } from '../../_ui/shell'
import { addAccount, bankRepaired, disconnectBank, finishBankLink, removeAccount, startBankLink, syncNow, updateAccount } from '../../actions'

// ─── Bank connection window ───────────────────────────────────────────────
// The bank's sign-in happens inside the provider's own window. This page never
// sees a bank username or password; it only receives a one-time token.

interface LinkHandler { open: () => void; destroy: () => void }
interface LinkMeta { institution?: { institution_id?: string | null; name?: string | null } | null }
declare global {
  interface Window {
    Plaid?: { create: (o: { token: string; receivedRedirectUri?: string; onSuccess: (publicToken: string, meta: LinkMeta) => void; onExit: () => void }) => LinkHandler }
  }
}

const SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'
const KEY = 'money-link'

function loadLink(): Promise<void> {
  if (window.Plaid) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('load'))
    document.head.appendChild(s)
  })
}

function useBankLink() {
  const toast = useToast()
  const router = useRouter()
  const [busy, start] = useTransition()

  const openWith = useCallback(async (token: string, repairItemId: string | null, resumed: boolean) => {
    await loadLink()
    const handler = window.Plaid!.create({
      token,
      ...(resumed ? { receivedRedirectUri: window.location.href } : {}),
      onSuccess: (publicToken, meta) => {
        sessionStorage.removeItem(KEY)
        start(async () => {
          const r = repairItemId
            ? await bankRepaired(repairItemId)
            : await finishBankLink({ publicToken, institutionId: meta.institution?.institution_id ?? null, institutionName: meta.institution?.name ?? null })
          toast(r.ok ? r.message ?? 'Connected.' : r.error)
          if (resumed) router.replace('/money/accounts')
          router.refresh()
        })
        handler.destroy()
      },
      onExit: () => { sessionStorage.removeItem(KEY); handler.destroy() },
    })
    handler.open()
  }, [router, toast])

  // Some banks send you to their own site and back. Pick the flow up where it left off.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('oauth_state_id')) return
    const saved = sessionStorage.getItem(KEY)
    if (!saved) return
    const { token, repairItemId } = JSON.parse(saved) as { token: string; repairItemId: string | null }
    openWith(token, repairItemId, true).catch(() => toast('Could not reopen the bank window. Start again.'))
  }, [openWith, toast])

  const begin = (repairItemId: string | null = null) => start(async () => {
    const r = await startBankLink(repairItemId ?? undefined)
    if (!r.ok) return toast(r.error)
    sessionStorage.setItem(KEY, JSON.stringify({ token: r.token, repairItemId }))
    try {
      await openWith(r.token, repairItemId, false)
    } catch {
      toast('The bank connection window could not load. Check your connection and try again.')
    }
  })
  return { begin, busy }
}

export function ConnectBank({ ready, primary = true }: { ready: boolean; primary?: boolean }) {
  const { begin, busy } = useBankLink()
  return (
    <button className={`btn${primary ? ' primary' : ''}`} disabled={busy || !ready} onClick={() => begin()} title={ready ? undefined : 'Finish setup in Settings first'}>
      {busy ? 'Opening…' : 'Connect a bank or card'}
    </button>
  )
}

export function BankActions({ itemId, name, needsLogin }: { itemId: string; name: string; needsLogin: boolean }) {
  const { begin, busy } = useBankLink()
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {needsLogin && <button className="btn sm primary" disabled={busy} onClick={() => begin(itemId)}>Reconnect</button>}
      <ActionButton
        className="btn sm ghost danger"
        working="Removing…"
        confirm={`Disconnect ${name}? Its accounts and all of their transactions are deleted from this app. This cannot be undone. Your bank itself is not affected.`}
        run={() => disconnectBank(itemId)}
      >
        Disconnect
      </ActionButton>
    </div>
  )
}

export const SyncNow = () => <ActionButton className="btn" working="Syncing…" run={syncNow}>Sync now</ActionButton>

// ─── Account details ──────────────────────────────────────────────────────

export interface AccountView {
  id: string
  name: string
  type: string
  isManual: boolean
  hidden: boolean
  balance: number
  apr: number | null
  minPayment: number | null
  creditLimit: number | null
  promoApr: number | null
  promoEnds: string | null
  dueDate: string | null
}

const s = (v: number | string | null) => (v == null ? '' : String(v))

export function AccountEditor({ a }: { a: AccountView }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ apr: s(a.apr), minPayment: s(a.minPayment), creditLimit: s(a.creditLimit), promoApr: s(a.promoApr), promoEnds: s(a.promoEnds), dueDate: s(a.dueDate), balance: s(a.balance), hidden: a.hidden })
  const owes = a.type === 'credit' || a.type === 'loan'
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const num = (label: string, k: 'apr' | 'minPayment' | 'creditLimit' | 'promoApr' | 'balance', hint?: string) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" inputMode="decimal" value={f[k]} onChange={set(k)} placeholder="Not set" />
      {hint && <small>{hint}</small>}
    </label>
  )

  if (!open) return <button className="btn sm" onClick={() => setOpen(true)}>Edit</button>
  return (
    <div style={{ flexBasis: '100%', marginTop: 12, padding: 16, borderRadius: 12, background: '#0b0e14', border: '1px solid var(--m-line)' }}>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3" style={{ gap: 12 }}>
        {a.isManual && num('Current balance ($)', 'balance')}
        {owes && num('Interest rate (APR %)', 'apr', 'From your statement. Overrides what the bank reports.')}
        {owes && num('Minimum payment ($)', 'minPayment')}
        {a.type === 'credit' && num('Credit limit ($)', 'creditLimit')}
        {a.type === 'credit' && num('Promo rate (APR %)', 'promoApr', 'For a 0% or low-rate offer.')}
        {a.type === 'credit' && (
          <label className="field"><span>Promo ends</span><input className="input" type="date" value={f.promoEnds} onChange={set('promoEnds')} /></label>
        )}
      </div>
      <label className="small sub" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14, cursor: 'pointer' }}>
        <input type="checkbox" checked={f.hidden} onChange={(e) => setF((x) => ({ ...x, hidden: e.target.checked }))} style={{ width: 16, height: 16 }} />
        Leave this account out of every total and plan
      </label>
      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <ActionButton className="btn primary sm" working="Saving…" run={() => updateAccount(a.id, f)} onDone={() => setOpen(false)}>Save</ActionButton>
        <button className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
        {a.isManual && (
          <ActionButton className="btn sm ghost danger" confirm={`Remove ${a.name}? This cannot be undone.`} run={() => removeAccount(a.id)}>Remove account</ActionButton>
        )}
      </div>
    </div>
  )
}

export function AddAccount() {
  const [open, setOpen] = useState(false)
  const blank = { name: '', institution: '', type: 'credit' as 'depository' | 'credit' | 'loan' | 'investment', balance: '', apr: '', minPayment: '', creditLimit: '' }
  const [f, setF] = useState(blank)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const owes = f.type === 'credit' || f.type === 'loan'

  if (!open) return <button className="btn" onClick={() => setOpen(true)}>Add one by hand</button>
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2 className="h2">Add an account by hand</h2>
      <p className="sub small" style={{ marginTop: 3 }}>For anything that cannot be connected: a store card, a loan from family, a retirement plan. You update its balance yourself.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3" style={{ gap: 12, marginTop: 14 }}>
        <label className="field"><span>Name</span><input className="input" value={f.name} onChange={set('name')} maxLength={80} placeholder="e.g. Furniture store card" /></label>
        <label className="field"><span>Bank or lender (optional)</span><input className="input" value={f.institution} onChange={set('institution')} maxLength={80} /></label>
        <label className="field"><span>Kind</span>
          <select className="input" value={f.type} onChange={set('type')}>
            <option value="credit">Credit card</option><option value="loan">Loan</option><option value="depository">Checking or savings</option><option value="investment">Investment or retirement</option>
          </select>
        </label>
        <label className="field"><span>{owes ? 'Balance owed ($)' : 'Balance ($)'}</span><input className="input" inputMode="decimal" value={f.balance} onChange={set('balance')} /></label>
        {owes && <label className="field"><span>Interest rate (APR %)</span><input className="input" inputMode="decimal" value={f.apr} onChange={set('apr')} /></label>}
        {owes && <label className="field"><span>Minimum payment ($)</span><input className="input" inputMode="decimal" value={f.minPayment} onChange={set('minPayment')} /></label>}
        {f.type === 'credit' && <label className="field"><span>Credit limit ($)</span><input className="input" inputMode="decimal" value={f.creditLimit} onChange={set('creditLimit')} /></label>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <ActionButton className="btn primary" working="Adding…" disabled={!f.name.trim() || f.balance === ''} run={() => addAccount(f)} onDone={() => { setF(blank); setOpen(false) }}>Add account</ActionButton>
        <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}
