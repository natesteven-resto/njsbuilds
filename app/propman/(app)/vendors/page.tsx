'use client'
import { SectionTabs } from '../../_components/SectionTabs'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { FileWarning, Plus, Search } from 'lucide-react'
import { VendorForm, type VendorPrefill } from '../../_components/VendorForm'
import { initials } from '../../_lib/agenda'
import { today } from '../../_lib/dates'
import { fmtMoney } from '../../_lib/money'
import { useDB, useHydrated } from '../../_lib/store'
import { VENDOR_TRADES } from '../../_lib/types'
import { focus1099Year, guessTrade, threshold1099, vendorPayments, vendorSuggestions, vendorYear } from '../../_lib/vendors'

export default function VendorsPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const on = today()
  const [year, setYear] = useState(() => focus1099Year(on))
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ prefill?: VendorPrefill } | null>(null)
  const [moreSuggestions, setMoreSuggestions] = useState(false)

  const rows = useMemo(() => db.vendors.map((v) => {
    const payments = vendorPayments(db, v)
    return { v, year: vendorYear(db, v, year, payments), last: payments.reduce((a, t) => (t.date > a ? t.date : a), '') }
  }).sort((a, b) => a.v.name.localeCompare(b.v.name)), [db, year])
  const suggestions = useMemo(() => vendorSuggestions(db), [db])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />

  const needle = q.trim().toLowerCase()
  const shown = rows.filter(({ v }) => !needle || (v.name + ' ' + (v.aka ?? []).join(' ') + ' ' + v.phone + ' ' + VENDOR_TRADES.find((t) => t.id === v.trade)?.label).toLowerCase().includes(needle))
  const need = rows.filter((r) => r.year.needs1099)
  const thisYear = parseInt(on.slice(0, 4), 10)
  const limit = threshold1099(year)

  return (
    <div className="db-page">
      <SectionTabs group="maintenance" />
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Vendors</h1>
          <div className="db-sub">Plumbers, lawn care, your CPA: who you call, what you’ve paid them.</div>
        </div>
        <button type="button" className="db-btn db-btn-primary" onClick={() => setForm({})}><Plus /> Add vendor</button>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
        <div className="db-card-head" style={{ marginBottom: 0 }}>
          <h2 className="db-h2">1099s for {year}</h2>
          <div className="db-seg" role="group" aria-label="Tax year">
            {[thisYear - 1, thisYear].map((y) => <button key={y} type="button" aria-pressed={year === y} onClick={() => setYear(y)}>{y}</button>)}
          </div>
        </div>
        {need.length === 0 ? (
          <div className="db-muted" style={{ fontSize: 14 }}>
            Nobody you’ve paid has reached {fmtMoney(limit, { cents: false })} in {year}, so no 1099s {year < thisYear ? 'were' : 'are'} needed{db.vendors.length === 0 ? ' (add your vendors so PropMan can watch for this)' : ''}.
          </div>
        ) : (
          <>
            <div className="db-muted" style={{ fontSize: 14 }}>
              {need.length === 1 ? 'One vendor needs' : need.length + ' vendors need'} a 1099-NEC from you, due to them and the IRS by <b>Jan 31, {year + 1}</b>.
            </div>
            <div className="db-list">
              {need.map(({ v, year: y }) => (
                <Link key={v.id} href={'/propman/vendors/' + v.id} className="db-li">
                  <span className="db-li-main">
                    <span className="db-li-title" style={{ display: 'block' }}>{v.name}</span>
                    <span className="db-li-sub" style={{ display: 'block' }}>{fmtMoney(y.reportable, { cents: false })} paid by check or bank{y.paid > y.reportable ? ' (plus ' + fmtMoney(y.paid - y.reportable, { cents: false }) + ' by card)' : ''}</span>
                  </span>
                  <span className={'db-pill ' + (v.w9 ? 'db-pill-income' : 'db-pill-expense')}>{v.w9 ? 'W-9 on file' : 'Need W-9'}</span>
                </Link>
              ))}
            </div>
          </>
        )}
        <div className="db-help">
          A 1099 is needed when you pay one person or business {fmtMoney(limit, { cents: false })} or more in a year for work on your rentals{year >= 2026 ? ' (it was $600 before 2026)' : ''}. Payments by credit card don’t count, and corporations don’t get one.
        </div>
      </div>

      {db.vendors.length > 0 && (
        <div style={{ position: 'relative', maxWidth: 360 }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--db-faint)' }} />
          <input className="db-input" style={{ paddingLeft: 36, height: 40 }} placeholder="Search name, trade, phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search vendors" />
        </div>
      )}

      {db.vendors.length === 0 ? (
        <div className="db-card db-card-pad db-faint">No vendors yet. Add the people you call, or pick them from your books below.</div>
      ) : shown.length === 0 ? (
        <div className="db-card db-card-pad db-faint">No vendors match “{q}”.</div>
      ) : (
        <div className="db-list">
          {shown.map(({ v, year: y }) => (
            <Link key={v.id} href={'/propman/vendors/' + v.id} className="db-li">
              <span className="db-avatar" style={{ background: 'var(--db-bg2)', color: 'var(--db-text)', border: '1px solid var(--db-line)' }}>{initials(v.name)}</span>
              <span className="db-li-main">
                <span className="db-li-title" style={{ display: 'block' }}>{v.name}</span>
                <span className="db-li-sub" style={{ display: 'block' }}>{VENDOR_TRADES.find((t) => t.id === v.trade)?.label}{v.phone ? ' · ' + v.phone : ''}</span>
              </span>
              <span className="db-li-right" style={{ textAlign: 'right' }}>
                <span className="db-num" style={{ display: 'block', fontWeight: 650 }}>{y.paid ? fmtMoney(y.paid, { cents: false }) : <span className="db-faint">$0</span>}</span>
                <span className="db-faint" style={{ display: 'block', fontSize: 12 }}>in {year}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
          <div>
            <h2 className="db-h2">From your books</h2>
            <div className="db-sub">People you’ve paid for work who aren’t in your vendors yet.</div>
          </div>
          <div className="db-list">
            {(moreSuggestions ? suggestions : suggestions.slice(0, 5)).map((s) => (
              <div key={s.name} className="db-li" style={{ cursor: 'default' }}>
                <span className="db-li-main">
                  <span className="db-li-title" style={{ display: 'block' }}>{s.name}</span>
                  <span className="db-li-sub" style={{ display: 'block' }}>{s.count ? s.count + (s.count === 1 ? ' payment' : ' payments') + ' · ' + fmtMoney(s.total, { cents: false }) + ' all time' : 'On a repair'}</span>
                </span>
                <button type="button" className="db-btn db-btn-sm" onClick={() => setForm({ prefill: { name: s.name, trade: guessTrade(s.name, s.categoryId) } })}><Plus /> Add</button>
              </div>
            ))}
          </div>
          {suggestions.length > 5 && <button type="button" className="db-linkbtn" style={{ justifySelf: 'start' }} onClick={() => setMoreSuggestions((x) => !x)}>{moreSuggestions ? 'Show fewer' : 'Show all ' + suggestions.length}</button>}
        </div>
      )}

      {need.some((r) => !r.v.w9) && (
        <div className="db-help" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <FileWarning size={16} style={{ flex: 'none', marginTop: 2 }} />
          Ask for a W-9 before you pay someone new. It’s much easier than chasing it in January.
        </div>
      )}

      {form && <VendorForm prefill={form.prefill} onClose={() => setForm(null)} />}
    </div>
  )
}
