'use client'

import { useMemo, useState } from 'react'

import { CATEGORIES } from '@/lib/money/categories'
import { fmtDay, usd } from '@/lib/money/util'

import { ActionButton } from '../../_ui/shell'
import { recategorize } from '../../actions'

export interface TxnView {
  id: string
  date: string
  merchant: string
  name: string
  amount: number
  category: string
  account: string
  pending: boolean
  note: string | null
}

const LABEL = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]))
const PAGE = 60

export function TxnTable({ txns }: { txns: TxnView[] }) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [editing, setEditing] = useState<string | null>(null)
  const [pick, setPick] = useState('')
  const [all, setAll] = useState(true)

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return txns.filter((t) => (!cat || t.category === cat) && (!needle || t.merchant.toLowerCase().includes(needle) || t.name.toLowerCase().includes(needle) || t.account.toLowerCase().includes(needle)))
  }, [txns, q, cat])
  const total = list.reduce((s, t) => s + t.amount, 0)

  return (
    <div className="card flush">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: 16, alignItems: 'center' }}>
        <input className="input" style={{ flex: '1 1 220px', maxWidth: 360 }} type="search" placeholder="Search merchant or account" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE) }} aria-label="Search transactions" />
        <select className="input" style={{ flex: '0 1 220px' }} value={cat} onChange={(e) => { setCat(e.target.value); setShown(PAGE) }} aria-label="Filter by category">
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <span className="small sub" style={{ marginLeft: 'auto' }}>{list.length.toLocaleString()} shown · net {usd(total)}</span>
      </div>
      <div className="scroll-x" style={{ borderTop: '1px solid var(--m-line)' }}>
        <table className="tbl">
          <thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Account</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {list.slice(0, shown).map((t) => (
              <tr key={t.id}>
                <td className="sub" style={{ whiteSpace: 'nowrap' }}>{fmtDay(t.date)}{t.date.slice(0, 4) !== txns[0]?.date.slice(0, 4) ? `, ${t.date.slice(0, 4)}` : ''}</td>
                <td style={{ minWidth: 130 }}>
                  <strong style={{ fontWeight: 600 }}>{t.merchant}</strong>{t.pending && <span className="pill" style={{ marginLeft: 8 }}>Pending</span>}
                  {t.note && <div className="small dim">{t.note}</div>}
                </td>
                <td style={{ minWidth: 120 }}>
                  {editing === t.id ? (
                    <div style={{ display: 'grid', gap: 8 }}>
                      <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={`Category for ${t.merchant}`}>
                        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                      </select>
                      <label className="small sub" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Every {t.merchant} charge
                      </label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <ActionButton className="btn sm primary" run={() => recategorize(t.id, pick, all)} onDone={() => setEditing(null)}>Save</ActionButton>
                        <button className="btn sm ghost" onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <button className="btn sm ghost" style={{ paddingLeft: 0 }} onClick={() => { setEditing(t.id); setPick(t.category); setAll(true) }} title="Change category">
                      {LABEL.get(t.category) ?? t.category}
                    </button>
                  )}
                </td>
                <td className="sub small">{t.account}</td>
                <td className={`num${t.amount < 0 ? ' good' : ''}`} style={{ fontWeight: 600 }}>{t.amount < 0 ? `+${usd(-t.amount, { cents: true })}` : usd(t.amount, { cents: true })}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={5} className="sub">Nothing matches.</td></tr>}
          </tbody>
        </table>
      </div>
      {list.length > shown && (
        <div style={{ padding: 14, textAlign: 'center', borderTop: '1px solid var(--m-line)' }}>
          <button className="btn" onClick={() => setShown((n) => n + PAGE * 2)}>Show more</button>
        </div>
      )}
    </div>
  )
}
