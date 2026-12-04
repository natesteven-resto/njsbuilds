'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Mail, MessageSquare, PiggyBank, Plus, Trash2 } from 'lucide-react'
import { categoryById } from '../_lib/categories'
import { fmtDate, today } from '../_lib/dates'
import { DEDUCTION_KINDS, depositDueBy, depositLedger, settlementLetter, settlementTransactions, type Deduction, type DeductionKind } from '../_lib/deposits'
import { fmtMoney, parseMoney } from '../_lib/money'
import { settleDeposit, unsettleDeposit, useDB } from '../_lib/store'
import type { DB, Tenant } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'

function addressOf(db: DB, t: Tenant): string {
  const p = db.properties.find((x) => x.id === t.propertyId)
  if (!p) return ''
  const u = p.units.length > 1 ? p.units.find((x) => x.id === t.unitId)?.label : ''
  return [p.address || p.name, u, [p.city, p.state].filter(Boolean).join(', ')].filter(Boolean).join(', ')
}

/** Rebuild the itemized list from what a settlement booked. */
function bookedDeductions(db: DB, t: Tenant): Deduction[] {
  return db.transactions
    .filter((x) => x.tenantId === t.id && x.kind === 'income' && x.memo.startsWith('Kept from deposit: ') && (!t.depositSettledOn || x.date === t.depositSettledOn))
    .map((x) => ({ kind: x.categoryId === 'rent' ? 'rent' : 'other', reason: x.memo.slice('Kept from deposit: '.length), amount: x.amount }))
}

export function DepositCard({ tenant }: { tenant: Tenant }) {
  const db = useDB()
  const { openTx } = useUI()
  const [settling, setSettling] = useState(false)
  const [letter, setLetter] = useState<string | null>(null)
  const led = useMemo(() => depositLedger(db, tenant), [db, tenant])
  const dueBy = depositDueBy(db, tenant)
  const on = today()
  const movedOut = !!tenant.moveOut && tenant.moveOut <= on

  // Today links here with #deposit; the page renders after load, so scroll once it's on screen.
  useEffect(() => {
    if (window.location.hash === '#deposit') document.getElementById('deposit')?.scrollIntoView({ block: 'start' })
  }, [])

  if (!led.agreed && !led.entries.length) {
    return (
      <div id="deposit" className="db-card db-card-pad">
        <div className="db-card-head"><h2 className="db-h2">Deposit</h2></div>
        <div className="db-faint">No deposit on file. Add one by editing the tenant, or record it when it comes in.</div>
        <button type="button" className="db-btn db-btn-sm" style={{ marginTop: 10 }} onClick={() => openTx({ prefill: { kind: 'income', categoryId: 'security_deposit', propertyId: tenant.propertyId, unitId: tenant.unitId, payee: tenant.name, tenantId: tenant.id } })}><Plus /> Record deposit</button>
      </div>
    )
  }

  const showLetter = () => {
    if (tenant.depositStatement) { setLetter(tenant.depositStatement); return }
    setLetter(settlementLetter({ tenant, address: addressOf(db, tenant), landlord: db.settings.businessName, held: led.held + led.returned + led.kept, deductions: bookedDeductions(db, tenant), refund: led.returned, date: tenant.depositSettledOn ?? on }))
  }

  return (
    <div id="deposit" className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
      <div className="db-card-head" style={{ margin: 0 }}>
        <h2 className="db-h2">Deposit</h2>
        {tenant.depositSettledOn ? <span className="db-pill db-pill-muted">Settled {fmtDate(tenant.depositSettledOn)}</span>
          : movedOut && led.held > 0 ? <span className="db-pill db-pill-brand">Due back by {fmtDate(dueBy!)}</span> : null}
      </div>

      <dl className="db-dl">
        <dt>On the lease</dt><dd className="db-num">{fmtMoney(led.agreed)}</dd>
        <dt>Received</dt>
        <dd className="db-num">{led.received ? fmtMoney(led.received) : <span className="db-faint">Not in your books</span>}</dd>
        {led.returned > 0 && <><dt>Returned</dt><dd className="db-num">{fmtMoney(led.returned)}</dd></>}
        {led.kept > 0 && <><dt>Kept</dt><dd className="db-num">{fmtMoney(led.kept)}</dd></>}
        <dt><b style={{ color: 'var(--db-text)' }}>Holding now</b></dt><dd className="db-num"><b>{fmtMoney(led.held)}</b></dd>
      </dl>

      {led.entries.length > 0 && (
        <div style={{ display: 'grid', gap: 4, fontSize: 13 }}>
          {led.entries.map((x) => (
            <button key={x.id} type="button" onClick={() => openTx({ edit: x })} style={{ display: 'flex', gap: 8, background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
              <span className="db-faint db-num" style={{ width: 52, flex: 'none' }}>{fmtDate(x.date)}</span>
              <span style={{ flex: 1, minWidth: 0 }}>{categoryById(x.categoryId).name}</span>
              <span className="db-num">{fmtMoney(x.amount)}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {led.notInBooks && !tenant.depositSettledOn && (
          <button type="button" className="db-btn db-btn-sm" onClick={() => openTx({ prefill: { kind: 'income', categoryId: 'security_deposit', propertyId: tenant.propertyId, unitId: tenant.unitId, amount: led.agreed, date: tenant.leaseStart, payee: tenant.name, tenantId: tenant.id, memo: 'Security deposit' } })}><Plus /> Record it in the books</button>
        )}
        {!tenant.depositSettledOn && led.held > 0 && (
          <button type="button" className={'db-btn db-btn-sm' + (movedOut ? ' db-btn-primary' : '')} onClick={() => setSettling(true)}><PiggyBank /> {movedOut ? 'Settle deposit' : 'Settle at move-out'}</button>
        )}
        {tenant.depositSettledOn && <button type="button" className="db-btn db-btn-sm" onClick={showLetter}>Itemized statement</button>}
      </div>
      {!tenant.depositSettledOn && led.held > 0 && !tenant.moveOut && <div className="db-help">When they move out, set a move-out date on the tenant and settle the deposit here.</div>}

      {settling && <SettleSheet tenant={tenant} held={led.held} onClose={() => setSettling(false)} onDone={(l) => { setSettling(false); setLetter(l) }} />}
      {letter !== null && <LetterSheet tenant={tenant} letter={letter} onClose={() => setLetter(null)} />}
    </div>
  )
}

interface Row { kind: DeductionKind; reason: string; amount: string }

function SettleSheet({ tenant, held, onClose, onDone }: { tenant: Tenant; held: number; onClose: () => void; onDone: (letter: string) => void }) {
  const db = useDB()
  const { toast } = useUI()
  const [date, setDate] = useState(today())
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState('')
  const deductions: Deduction[] = rows.map((r) => ({ kind: r.kind, reason: r.reason, amount: parseMoney(r.amount) ?? 0 }))
  const kept = deductions.reduce((a, d) => a + Math.max(0, d.amount), 0)
  const refund = Math.max(0, held - kept)
  const owes = Math.max(0, kept - held)

  const setRow = (i: number, p: Partial<Row>) => setRows((all) => all.map((r, k) => (k === i ? { ...r, ...p } : r)))

  const save = () => {
    if (rows.some((r) => (parseMoney(r.amount) ?? 0) <= 0)) { setError('Every deduction needs an amount (or remove it).'); return }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Pick a date.'); return }
    // Only the part covered by the deposit is booked as kept; anything beyond it the tenant still owes.
    let left = held
    const covered = deductions.map((d) => { const a = Math.min(d.amount, left); left -= a; return { ...d, amount: a } }).filter((d) => d.amount > 0)
    const account = db.settings.lastAccount || db.settings.accounts[0] || ''
    const letter = settlementLetter({ tenant, address: addressOf(db, tenant), landlord: db.settings.businessName, held, deductions, refund, date })
    const txs = settleDeposit(tenant.id, date, settlementTransactions(tenant, date, covered, refund, account), letter)
    toast('Deposit settled', { label: 'Undo', onClick: () => unsettleDeposit(tenant.id, txs.map((t) => t.id)) })
    onDone(letter)
  }

  return (
    <Modal title={'Settle deposit · ' + tenant.name} onClose={onClose}>
      <div className="db-form">
        <div className="db-sub">Holding <b className="db-num" style={{ color: 'var(--db-text)' }}>{fmtMoney(held)}</b>. Add anything you’re keeping, with a reason. The rest goes back to them.</div>

        {rows.map((r, i) => (
          <div key={i} className="db-card" style={{ padding: 12, display: 'grid', gap: 8, background: 'var(--db-bg2)' }}>
            <div className="db-chips">
              {DEDUCTION_KINDS.map((k) => <button key={k.id} type="button" className="db-chip db-chip-sm" aria-pressed={r.kind === k.id} onClick={() => setRow(i, { kind: k.id })}>{k.label}</button>)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 120px auto', gap: 8 }}>
              <input className="db-input" placeholder={r.kind === 'rent' ? 'e.g. November rent' : r.kind === 'damage' ? 'e.g. Hole in bedroom wall' : r.kind === 'cleaning' ? 'e.g. Carpet cleaning' : 'What for'} value={r.reason} onChange={(e) => setRow(i, { reason: e.target.value })} aria-label="Reason" />
              <input className="db-input db-num" inputMode="decimal" placeholder="0.00" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} aria-label="Amount" />
              <button type="button" className="db-btn db-btn-ghost db-btn-icon" onClick={() => setRows((all) => all.filter((_, k) => k !== i))} aria-label="Remove"><Trash2 /></button>
            </div>
          </div>
        ))}
        <button type="button" className="db-btn db-btn-sm" style={{ justifySelf: 'start', alignSelf: 'flex-start' }} onClick={() => setRows((all) => [...all, { kind: rows.length ? 'damage' : 'cleaning', reason: '', amount: '' }])}><Plus /> {rows.length ? 'Add another' : 'Keep some of it'}</button>

        <div className="db-field">
          <label className="db-label" htmlFor="dep-date">Date</label>
          <input id="dep-date" type="date" className="db-input" style={{ maxWidth: 200 }} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        <dl className="db-dl" style={{ fontSize: 15 }}>
          <dt>Deposit</dt><dd className="db-num">{fmtMoney(held)}</dd>
          {kept > 0 && <><dt>Keeping</dt><dd className="db-num">−{fmtMoney(kept)}</dd></>}
          <dt><b style={{ color: 'var(--db-text)' }}>{owes ? 'They still owe' : 'Refund'}</b></dt>
          <dd className={'db-num ' + (owes ? 'db-expense' : 'db-income')}><b>{fmtMoney(owes || refund)}</b></dd>
        </dl>
        {owes > 0 && <div className="db-help">Deductions are more than the deposit. PropMan books the deposit as kept; the extra {fmtMoney(owes)} isn’t booked until they pay it.</div>}

        {error && <div className="db-error" role="alert">{error}</div>}
        <button type="button" className="db-btn db-btn-primary" style={{ height: 44 }} onClick={save}><Check /> {refund > 0 ? 'Settle and record ' + fmtMoney(refund, { cents: refund % 100 !== 0 }) + ' refund' : 'Settle deposit'}</button>
        <div className="db-help">This adds the refund and anything kept to your books, and writes up an itemized statement you can send them.</div>
      </div>
    </Modal>
  )
}

function LetterSheet({ tenant, letter, onClose }: { tenant: Tenant; letter: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const tel = tenant.phone.replace(/[^\d+]/g, '')
  const copy = async () => {
    try { await navigator.clipboard.writeText(letter); setCopied(true) } catch { setCopied(false) }
  }
  return (
    <Modal title="Itemized statement" onClose={onClose}>
      <div className="db-form">
        <div className="db-sub">Most states require you to send this within the return deadline. Keep a copy.</div>
        <pre className="db-letter">{letter}</pre>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="db-btn" onClick={copy}>{copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}</button>
          {tenant.email && <a className="db-btn" href={'mailto:' + tenant.email + '?subject=' + encodeURIComponent('Your security deposit') + '&body=' + encodeURIComponent(letter)}><Mail /> Email</a>}
          {tel && <a className="db-btn" href={'sms:' + tel + '?&body=' + encodeURIComponent(letter)}><MessageSquare /> Text</a>}
          <button type="button" className="db-btn db-btn-ghost" onClick={onClose}>Done</button>
        </div>
      </div>
    </Modal>
  )
}

