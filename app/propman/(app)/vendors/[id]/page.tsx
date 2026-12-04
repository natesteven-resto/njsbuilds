'use client'

import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { ChevronLeft, Mail, MessageSquare, Pencil, Phone, Plus } from 'lucide-react'
import { TxList } from '../../../_components/TxList'
import { useUI } from '../../../_components/ui'
import { VendorForm } from '../../../_components/VendorForm'
import { initials, unitName } from '../../../_lib/agenda'
import { fmtDate, today } from '../../../_lib/dates'
import { fmtMoney } from '../../../_lib/money'
import { updateVendor, useDB, useHydrated } from '../../../_lib/store'
import { ISSUE_STATUSES, VENDOR_TRADES } from '../../../_lib/types'
import { focus1099Year, threshold1099, vendorJobs, vendorPayments, vendorYear } from '../../../_lib/vendors'

export default function VendorPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const db = useDB()
  const hydrated = useHydrated()
  const { openTx, toast } = useUI()
  const [editing, setEditing] = useState(false)
  const v = db.vendors.find((x) => x.id === id)
  const payments = useMemo(() => (v ? vendorPayments(db, v) : []), [db, v])
  const jobs = useMemo(() => (v ? vendorJobs(db, v) : []), [db, v])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (!v) {
    return (
      <div className="db-hero">
        <h1 className="db-display">Vendor not found</h1>
        <p>They may have been removed, or this link came from another device.</p>
        <Link href="/propman/vendors" className="db-btn">All vendors</Link>
      </div>
    )
  }

  const on = today()
  const thisYear = parseInt(on.slice(0, 4), 10)
  const taxYear = focus1099Year(on)
  const yr = vendorYear(db, v, thisYear, payments)
  const tax = vendorYear(db, v, taxYear, payments)
  const allTime = payments.reduce((a, t) => a + t.amount, 0)
  const tel = v.phone.replace(/[^\d+]/g, '')
  const open = jobs.filter((j) => j.status !== 'done')
  const trade = VENDOR_TRADES.find((t) => t.id === v.trade)?.label
  const billCategory = v.trade === 'cleaning' || v.trade === 'lawn' || v.trade === 'pest' ? 'cleaning_maintenance' : v.trade === 'accountant' || v.trade === 'lawyer' ? 'legal_professional' : 'repairs'

  return (
    <div className="db-page">
      <div>
        <Link href="/propman/vendors" className="db-btn db-btn-ghost db-btn-sm" style={{ marginLeft: -10, marginBottom: 6 }}><ChevronLeft /> Vendors</Link>
        <div className="db-head">
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0 }}>
            <span className="db-avatar" style={{ width: 52, height: 52, fontSize: 17, background: 'var(--db-bg2)', color: 'var(--db-text)', border: '1px solid var(--db-line)' }}>{initials(v.name)}</span>
            <div style={{ minWidth: 0 }}>
              <h1 className="db-h1 db-display">{v.name}</h1>
              <div className="db-sub">{trade}{v.aka?.length ? ' · also “' + v.aka.join('”, “') + '”' : ''}</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {tel && <a className="db-btn" href={'tel:' + tel}><Phone /> Call</a>}
            {tel && <a className="db-btn" href={'sms:' + tel}><MessageSquare /> Text</a>}
            {v.email && <a className="db-btn" href={'mailto:' + v.email}><Mail /> Email</a>}
            <button type="button" className="db-btn" onClick={() => setEditing(true)}><Pencil /> Edit</button>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <div className="db-card db-kpi">
          <span className="db-kpi-label">Paid in {thisYear}</span>
          <span className="db-kpi-value db-num">{fmtMoney(yr.paid, { cents: false })}</span>
          <span className="db-kpi-foot">{payments.filter((t) => t.date.startsWith(String(thisYear))).length} payments</span>
        </div>
        <div className="db-card db-kpi">
          <span className="db-kpi-label">All time</span>
          <span className="db-kpi-value db-num">{fmtMoney(allTime, { cents: false })}</span>
          <span className="db-kpi-foot">{payments.length ? 'Since ' + fmtDate(payments.reduce((a, t) => (t.date < a ? t.date : a), payments[0].date), { year: true }) : 'No payments yet'}</span>
        </div>
        <div className="db-card db-kpi">
          <span className="db-kpi-label">Jobs</span>
          <span className="db-kpi-value db-num">{jobs.length}</span>
          <span className="db-kpi-foot">{open.length ? open.length + ' open now' : 'None open'}</span>
        </div>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 8 }}>
        <div className="db-card-head" style={{ marginBottom: 0 }}>
          <h2 className="db-h2">1099 for {taxYear}</h2>
          {v.no1099 ? <span className="db-pill db-pill-muted">Not needed</span> : tax.needs1099 ? <span className="db-pill db-pill-expense">Needed</span> : <span className="db-pill db-pill-muted">Not yet</span>}
        </div>
        <div className="db-muted" style={{ fontSize: 14 }}>
          {v.no1099
            ? 'Marked as a corporation or store, so they don’t get one.'
            : tax.needs1099
              ? 'You paid them ' + fmtMoney(tax.reportable, { cents: false }) + ' by check or bank in ' + taxYear + '. Send them a 1099-NEC by Jan 31, ' + (taxYear + 1) + '.'
              : fmtMoney(tax.reportable, { cents: false }) + ' paid by check or bank in ' + taxYear + '. A 1099 is needed at ' + fmtMoney(threshold1099(taxYear), { cents: false }) + '.'}
          {tax.paid > tax.reportable ? ' ' + fmtMoney(tax.paid - tax.reportable, { cents: false }) + ' paid by card doesn’t count.' : ''}
        </div>
        {!v.no1099 && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
            <input type="checkbox" checked={!!v.w9} onChange={(e) => { updateVendor(v.id, { w9: e.target.checked || undefined }); toast(e.target.checked ? 'W-9 marked on file' : 'W-9 unmarked') }} />
            I have their W-9
          </label>
        )}
      </div>

      {v.notes && (
        <div className="db-card db-card-pad">
          <h2 className="db-h2" style={{ marginBottom: 6 }}>Notes</h2>
          <div style={{ whiteSpace: 'pre-wrap' }}>{v.notes}</div>
        </div>
      )}

      <div>
        <div className="db-card-head" style={{ marginBottom: 6 }}><h2 className="db-h2">Jobs</h2></div>
        {jobs.length === 0 ? (
          <div className="db-card db-card-pad db-faint">No repairs assigned to {v.name} yet. Set “Handled by” on a repair to see it here.</div>
        ) : (
          <div className="db-list">
            {jobs.map((j) => {
              const p = db.properties.find((x) => x.id === j.propertyId)
              const u = p?.units.find((x) => x.id === j.unitId)
              return (
                <Link key={j.id} href={'/propman/maintenance/' + j.id} className="db-li">
                  <span className="db-li-main">
                    <span className="db-li-title" style={{ display: 'block' }}>{j.title}</span>
                    <span className="db-li-sub" style={{ display: 'block' }}>{p ? unitName(p, u) + ' · ' : ''}{fmtDate(j.reportedOn, { year: true })}</span>
                  </span>
                  <span className={'db-pill ' + (j.status === 'done' ? 'db-pill-income' : 'db-pill-brand')}>{ISSUE_STATUSES.find((s) => s.id === j.status)?.label}</span>
                </Link>
              )
            })}
          </div>
        )}
      </div>

      <div>
        <div className="db-card-head" style={{ marginBottom: 6 }}>
          <h2 className="db-h2">Payments</h2>
          <button type="button" className="db-btn db-btn-sm" onClick={() => openTx({ prefill: { kind: 'expense', payee: v.name, categoryId: billCategory } })}><Plus /> Add a bill</button>
        </div>
        {payments.length === 0 ? <div className="db-card db-card-pad db-faint">No payments to {v.name} yet. Payments match by name: anything paid to “{v.name}”{v.aka?.length ? ' or their other names' : ''} shows up here.</div> : <TxList txs={payments} properties={db.properties} />}
      </div>

      {editing && <VendorForm edit={v} onClose={() => setEditing(false)} onDeleted={() => router.push('/propman/vendors')} />}
    </div>
  )
}
