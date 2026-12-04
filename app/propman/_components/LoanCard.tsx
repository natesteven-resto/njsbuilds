'use client'

import { useMemo, useState } from 'react'
import { Check, Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
import { fmtDate, relDay, today } from '../_lib/dates'
import { interestForYear, loanBalance, loanPayments, loanThisMonth, splitPayment, splitTotal, splitTransactions, type Split } from '../_lib/loans'
import { centsToInput, fmtMoney, parseMoney } from '../_lib/money'
import { addLoan, addTransactions, deleteLoan, removeTransactions, updateLoan, useDB } from '../_lib/store'
import type { Loan, Property } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'

export function LoanCard({ property }: { property: Property }) {
  const db = useDB()
  const [editing, setEditing] = useState<Loan | 'new' | null>(null)
  const [paying, setPaying] = useState<Loan | null>(null)
  const loans = db.loans.filter((l) => l.propertyId === property.id && !l.closed)
  const on = today()

  return (
    <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
      <div className="db-card-head" style={{ margin: 0 }}>
        <h2 className="db-h2">Mortgage</h2>
        <button type="button" className="db-btn db-btn-sm" onClick={() => setEditing('new')}><Plus /> {loans.length ? 'Add loan' : 'Add mortgage'}</button>
      </div>

      {loans.length === 0 && (
        <div className="db-faint" style={{ fontSize: 14 }}>
          Add the loan once and PropMan splits each payment into interest (deductible) and principal (not), so your taxes come out right.
        </div>
      )}

      {loans.map((l) => {
        const bal = loanBalance(db, l)
        const m = loanThisMonth(db, l, on)
        const last = loanPayments(db, l).slice(0, 3)
        const ytd = interestForYear(db, l, on.slice(0, 4))
        return (
          <div key={l.id} style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span className="db-tx-icon neutral" style={{ flex: 'none' }}><Landmark /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{l.lender}</b>
                <div className="db-sub db-num" style={{ fontSize: 13 }}>{fmtMoney(l.payment)}/mo &middot; {l.rate}% &middot; {fmtMoney(bal, { cents: false })} left</div>
              </div>
              <button type="button" className="db-btn db-btn-ghost db-btn-icon db-btn-sm" onClick={() => setEditing(l)} aria-label={'Edit ' + l.lender}><Pencil /></button>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {m.paid ? <span className="db-pill db-pill-income"><Check size={12} /> Paid this month</span>
                : m.due ? <span className={'db-pill ' + (m.due < on ? 'db-pill-expense' : 'db-pill-muted')}>Due {relDay(m.due, on)}</span> : null}
              <button type="button" className={'db-btn db-btn-sm' + (m.paid ? '' : ' db-btn-primary')} onClick={() => setPaying(l)}><Plus /> Record payment</button>
            </div>
            {last.length > 0 && (
              <div style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                {last.map((p) => (
                  <div key={p.date} style={{ display: 'flex', gap: 8 }}>
                    <span className="db-faint db-num" style={{ width: 52, flex: 'none' }}>{fmtDate(p.date)}</span>
                    <span className="db-num" style={{ flex: 1, minWidth: 0 }}>{fmtMoney(p.split.interest)} interest &middot; {fmtMoney(p.split.principal)} principal{p.split.taxes + p.split.insurance ? ' · ' + fmtMoney(p.split.taxes + p.split.insurance) + ' escrow' : ''}</span>
                  </div>
                ))}
              </div>
            )}
            {ytd > 0 && <div className="db-help">{fmtMoney(ytd)} interest so far this year. Check it against the lender’s Form 1098 in January.</div>}
          </div>
        )
      })}

      {editing && <LoanForm property={property} edit={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {paying && <PaySheet loan={paying} onClose={() => setPaying(null)} />}
    </div>
  )
}

function LoanForm({ property, edit, onClose }: { property: Property; edit?: Loan; onClose: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const lenders = useMemo(() => [...new Set(db.transactions.filter((t) => t.categoryId === 'mortgage_interest' && t.payee).map((t) => t.payee))], [db.transactions])
  const [lender, setLender] = useState(edit?.lender ?? (lenders.length === 1 ? lenders[0] : ''))
  const [payment, setPayment] = useState(edit ? centsToInput(edit.payment) : '')
  const [rate, setRate] = useState(edit ? String(edit.rate) : '')
  const [balance, setBalance] = useState(edit ? centsToInput(loanBalance(db, edit)) : '')
  const [asOf, setAsOf] = useState(today())
  const [escrow, setEscrow] = useState(!!(edit?.escrowTaxes || edit?.escrowInsurance))
  const [taxes, setTaxes] = useState(edit?.escrowTaxes ? centsToInput(edit.escrowTaxes) : '')
  const [insurance, setInsurance] = useState(edit?.escrowInsurance ? centsToInput(edit.escrowInsurance) : '')
  const [dueDay, setDueDay] = useState(String(edit?.dueDay ?? 1))
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const save = () => {
    const pay = parseMoney(payment)
    const bal = parseMoney(balance)
    const r = Number(rate.replace(/[^\d.]/g, ''))
    const tx = escrow ? parseMoney(taxes) ?? 0 : 0
    const ins = escrow ? parseMoney(insurance) ?? 0 : 0
    const day = parseInt(dueDay, 10)
    if (!lender.trim()) return setError('Who is the loan with?')
    if (!pay || pay <= 0) return setError('Enter the monthly payment.')
    if (!(r > 0 && r < 30)) return setError('Enter the interest rate, like 6.25.')
    if (bal === null || bal < 0) return setError('Enter what you still owe (from your latest statement).')
    if (tx + ins >= pay) return setError('Escrow can’t be more than the whole payment.')
    const balanceChanged = !edit || bal !== loanBalance(db, edit)
    const fields = {
      propertyId: property.id, lender: lender.trim(), payment: pay, rate: r, escrowTaxes: tx || undefined, escrowInsurance: ins || undefined,
      dueDay: Number.isFinite(day) ? Math.min(Math.max(day, 1), 28) : undefined,
      // Only move the balance date when the balance itself was changed.
      ...(balanceChanged ? { balance: bal, balanceAsOf: asOf } : {}),
    }
    if (edit) { updateLoan(edit.id, fields); toast('Loan updated') }
    else { addLoan({ ...fields, balance: bal, balanceAsOf: asOf }); toast('Mortgage added') }
    onClose()
  }

  return (
    <Modal title={edit ? 'Edit loan' : 'Add mortgage'} onClose={onClose}>
      <form className="db-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="db-sub">Everything here is on your monthly mortgage statement.</div>
        <div className="db-field">
          <label className="db-label" htmlFor="ln-lender">Lender</label>
          <input id="ln-lender" data-autofocus className="db-input" list="ln-lenders" value={lender} onChange={(e) => setLender(e.target.value)} placeholder="e.g. Emprise Bank" autoComplete="off" />
          <datalist id="ln-lenders">{lenders.map((x) => <option key={x} value={x} />)}</datalist>
        </div>
        <div className="db-grid2 db-stack">
          <div className="db-field">
            <label className="db-label" htmlFor="ln-pay">Monthly payment</label>
            <input id="ln-pay" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={payment} onChange={(e) => setPayment(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="ln-rate">Interest rate (%)</label>
            <input id="ln-rate" className="db-input db-num" inputMode="decimal" placeholder="6.25" value={rate} onChange={(e) => setRate(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="ln-bal">Principal balance</label>
            <input id="ln-bal" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={balance} onChange={(e) => setBalance(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="ln-asof">Balance as of</label>
            <input id="ln-asof" type="date" className="db-input" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="ln-due">Due on day</label>
            <input id="ln-due" className="db-input db-num" inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value.replace(/\D/g, ''))} />
          </div>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" checked={escrow} onChange={(e) => setEscrow(e.target.checked)} />
          The payment includes escrow (property taxes and/or insurance)
        </label>
        {escrow && (
          <div className="db-grid2 db-stack">
            <div className="db-field">
              <label className="db-label" htmlFor="ln-tax">Taxes per month</label>
              <input id="ln-tax" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={taxes} onChange={(e) => setTaxes(e.target.value)} />
            </div>
            <div className="db-field">
              <label className="db-label" htmlFor="ln-ins">Insurance per month</label>
              <input id="ln-ins" className="db-input db-num" inputMode="decimal" placeholder="0.00" value={insurance} onChange={(e) => setInsurance(e.target.value)} />
            </div>
          </div>
        )}
        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: '1 1 160px', height: 44 }}><Check /> {edit ? 'Save changes' : 'Add mortgage'}</button>
          {edit && <button type="button" className="db-btn" style={{ height: 44 }} onClick={() => { updateLoan(edit.id, { closed: true }); toast('Marked paid off'); onClose() }}>Paid off</button>}
          {edit && !confirmDelete && <button type="button" className="db-btn db-btn-ghost" style={{ height: 44 }} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</button>}
          {edit && confirmDelete && <button type="button" className="db-btn db-btn-danger" style={{ height: 44 }} onClick={() => { deleteLoan(edit.id); toast('Loan deleted. Past payments stay in your books.'); onClose() }}>Yes, delete it</button>}
        </div>
      </form>
    </Modal>
  )
}

const PARTS: { key: keyof Split; label: string; hint: string }[] = [
  { key: 'interest', label: 'Interest', hint: 'Deductible (Schedule E line 12)' },
  { key: 'principal', label: 'Principal', hint: 'Pays down the loan, not deductible' },
  { key: 'taxes', label: 'Escrow: property taxes', hint: 'Line 16' },
  { key: 'insurance', label: 'Escrow: insurance', hint: 'Line 9' },
]

function PaySheet({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const on = today()
  const m = loanThisMonth(db, loan, on)
  const [date, setDate] = useState(m.due && !m.paid ? m.due : on)
  const [amount, setAmount] = useState(centsToInput(loan.payment))
  const [account, setAccount] = useState(db.settings.lastAccount || db.settings.accounts[0] || '')
  const [custom, setCustom] = useState<Record<keyof Split, string> | null>(null)

  const total = parseMoney(amount) ?? 0
  const auto = splitPayment(db, loan, total, date)
  const parts: Split = custom
    ? { interest: parseMoney(custom.interest) ?? 0, principal: parseMoney(custom.principal) ?? 0, taxes: parseMoney(custom.taxes) ?? 0, insurance: parseMoney(custom.insurance) ?? 0 }
    : auto
  const off = splitTotal(parts) - total
  const hasEscrow = !!(loan.escrowTaxes || loan.escrowInsurance || parts.taxes || parts.insurance)

  const edit = (key: keyof Split, v: string) => {
    const base = custom ?? { interest: centsToInput(auto.interest), principal: centsToInput(auto.principal), taxes: centsToInput(auto.taxes), insurance: centsToInput(auto.insurance) }
    setCustom({ ...base, [key]: v })
  }

  const save = () => {
    if (total <= 0 || off !== 0) return
    const txs = addTransactions(splitTransactions(loan, parts, { date, account }))
    toast('Payment recorded: ' + fmtMoney(parts.interest) + ' interest', { label: 'Undo', onClick: () => removeTransactions(txs.map((t) => t.id)) })
    onClose()
  }

  return (
    <Modal title={'Mortgage payment · ' + loan.lender} onClose={onClose}>
      <div className="db-form">
        <div className="db-grid2 db-stack">
          <div className="db-field">
            <label className="db-label" htmlFor="lp-amt">Amount paid</label>
            <input id="lp-amt" data-autofocus className="db-input db-num" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setCustom(null) }} />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="lp-date">Date</label>
            <input id="lp-date" type="date" className="db-input" value={date} onChange={(e) => { setDate(e.target.value); setCustom(null) }} />
          </div>
        </div>

        <div className="db-card" style={{ padding: 12, background: 'var(--db-bg2)', display: 'grid', gap: 8 }}>
          <div className="db-sub" style={{ fontSize: 13 }}>Split{custom ? <> &middot; <button type="button" className="db-linkbtn" onClick={() => setCustom(null)}>Work it out again</button></> : ' (worked out from your balance and rate; change it to match your statement)'}</div>
          {PARTS.filter((p) => hasEscrow || (p.key !== 'taxes' && p.key !== 'insurance')).map((p) => (
            <div key={p.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 120px', gap: 8, alignItems: 'center' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{p.label}</div>
                <div className="db-faint" style={{ fontSize: 12 }}>{p.hint}</div>
              </div>
              <input className="db-input db-num" inputMode="decimal" aria-label={p.label} value={custom ? custom[p.key] : centsToInput(auto[p.key]) || '0.00'} onChange={(e) => edit(p.key, e.target.value)} />
            </div>
          ))}
          {off !== 0 && <div className="db-error">The parts add up to {fmtMoney(splitTotal(parts))}, {off > 0 ? fmtMoney(off) + ' more' : fmtMoney(-off) + ' less'} than the payment.</div>}
        </div>

        <div className="db-field">
          <label className="db-label" htmlFor="lp-acct">Paid from</label>
          <select id="lp-acct" className="db-select" value={account} onChange={(e) => setAccount(e.target.value)}>
            {db.settings.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        <button type="button" className="db-btn db-btn-primary" style={{ height: 44 }} disabled={total <= 0 || off !== 0} onClick={save}><Check /> Record {fmtMoney(total)}</button>
      </div>
    </Modal>
  )
}
