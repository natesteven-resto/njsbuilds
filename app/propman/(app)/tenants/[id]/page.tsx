'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { ChevronLeft, FileText, Mail, MessageSquare, PenLine, Pencil, Phone, Plus, Printer, Copy, Wrench } from 'lucide-react'
import { DepositCard } from '../../../_components/DepositCard'
import { LetterView } from '../../../_components/LetterSheet'
import { letterLabel } from '../../../_lib/letters'
import { TxList } from '../../../_components/TxList'
import { useUI } from '../../../_components/ui'
import { initials, tenantLabel } from '../../../_lib/agenda'
import { daysBetween, fmtDate, monthKey, relDay, today } from '../../../_lib/dates'
import { fmtMoney } from '../../../_lib/money'
import { isCurrentTenant, rentLines } from '../../../_lib/reports'
import { setFeeWaived, useDB, useHydrated } from '../../../_lib/store'
import { depositLedger } from '../../../_lib/deposits'
import { useCloudStatus } from '../../../_lib/cloud'
import type { Letter, Tenant } from '../../../_lib/types'
import { ISSUE_STATUSES } from '../../../_lib/types'

export default function TenantDetailPage() {
  const { id } = useParams<{ id: string }>()
  const db = useDB()
  const hydrated = useHydrated()
  const { openTenant, openTx, openIssue, openLetter, toast } = useUI()
  const on = today()
  const tenant = db.tenants.find((t) => t.id === id)

  // Payments from this tenant: matched by unit (and dates they lived there) or by payee name.
  const payments = useMemo(() => {
    if (!tenant) return []
    const name = tenant.name.trim().toLowerCase()
    return db.transactions.filter((t) => {
      if (t.kind !== 'income' || t.propertyId !== tenant.propertyId) return false
      if (t.tenantId) return t.tenantId === tenant.id
      if (t.payee.trim().toLowerCase() === name) return true
      const inUnit = t.unitId === tenant.unitId || (!t.unitId && db.properties.find((p) => p.id === tenant.propertyId)?.units.length === 1)
      const inDates = (!tenant.leaseStart || t.date >= tenant.leaseStart) && (!tenant.moveOut || t.date <= tenant.moveOut)
      return inUnit && inDates && !!tenant.leaseStart
    })
  }, [db.transactions, db.properties, tenant])
  const issues = useMemo(() => db.issues.filter((i) => i.tenantId === id).sort((a, b) => (a.reportedOn < b.reportedOn ? 1 : -1)), [db.issues, id])
  const line = useMemo(() => rentLines(db, monthKey(on), on).find((l) => l.tenant.id === id), [db, on, id])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (!tenant) {
    return (
      <div className="db-hero">
        <h1 className="db-display">Tenant not found</h1>
        <p>They may have been deleted, or this link came from another device.</p>
        <Link href="/propman/tenants" className="db-btn">All tenants</Link>
      </div>
    )
  }

  const p = db.properties.find((x) => x.id === tenant.propertyId)
  const unit = p?.units.find((u) => u.id === tenant.unitId)
  const current = isCurrentTenant(tenant, on)
  const leaseDays = tenant.leaseEnd ? daysBetween(on, tenant.leaseEnd) : null
  // Money they actually paid: not deposits, and not deposit money you kept at move-out.
  const paidTotal = payments.filter((t) => t.categoryId !== 'security_deposit' && !t.memo.startsWith('Kept from deposit')).reduce((a, t) => a + t.amount, 0)
  const tel = tenant.phone.replace(/[^\d+]/g, '')

  return (
    <div className="db-page">
      <div>
        <Link href="/propman/tenants" className="db-btn db-btn-ghost db-btn-sm" style={{ marginLeft: -10, marginBottom: 6 }}><ChevronLeft /> Tenants</Link>
        <div className="db-head">
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0 }}>
            <span className="db-avatar" style={{ width: 52, height: 52, fontSize: 17, background: p?.color }}>{initials(tenant.name)}</span>
            <div style={{ minWidth: 0 }}>
              <h1 className="db-h1 db-display">{tenant.name}</h1>
              <div className="db-sub">
                {p ? <Link href={'/propman/properties/' + p.id} style={{ color: 'inherit' }}>{tenantLabel(tenant, db)}</Link> : null}
                {current ? '' : ' · moved out ' + fmtDate(tenant.moveOut!, { year: true })}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {tel && <a className="db-btn" href={'tel:' + tel}><Phone /> Call</a>}
            {tel && <a className="db-btn" href={'sms:' + tel}><MessageSquare /> Text</a>}
            {tenant.email && <a className="db-btn" href={'mailto:' + tenant.email}><Mail /> Email</a>}
            <button type="button" className="db-btn" onClick={() => openLetter({ tenantId: tenant.id })}><PenLine /> Letter</button>
            <button type="button" className="db-btn" onClick={() => openTenant({ edit: tenant })}><Pencil /> Edit</button>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <div className="db-card db-kpi">
          <span className="db-kpi-label">Rent</span>
          <span className="db-kpi-value db-num">{fmtMoney(unit?.rent ?? 0, { cents: false })}</span>
          <span className="db-kpi-foot">Due on the {ordinal(tenant.dueDay)}</span>
        </div>
        {current && line && (
          <div className="db-card db-kpi">
            <span className="db-kpi-label">This month</span>
            <span className={'db-kpi-value db-num ' + (line.state === 'paid' ? 'db-income' : line.state === 'late' || line.state === 'partial' ? 'db-expense' : '')}>{line.state === 'paid' ? 'Paid' : fmtMoney(line.owed, { cents: false })}</span>
            <span className="db-kpi-foot">{line.state === 'paid' ? fmtMoney(line.paid, { cents: false }) + ' received' : line.state === 'upcoming' ? 'Due ' + relDay(line.due, on) : 'Owed since ' + fmtDate(line.due)}</span>
            {line.fee > 0 && line.state !== 'paid' && (
              <span className="db-kpi-foot">Includes {fmtMoney(line.fee, { cents: false })} late fee &middot; <button type="button" className="db-linkbtn" onClick={() => { setFeeWaived(tenant.id, line.due.slice(0, 7), true); toast('Late fee waived', { label: 'Undo', onClick: () => setFeeWaived(tenant.id, line.due.slice(0, 7), false) }) }}>Waive</button></span>
            )}
            {line.feeWaived && <span className="db-kpi-foot">Late fee waived &middot; <button type="button" className="db-linkbtn" onClick={() => setFeeWaived(tenant.id, line.due.slice(0, 7), false)}>Undo</button></span>}
          </div>
        )}
        <div className="db-card db-kpi">
          <span className="db-kpi-label">Lease</span>
          <span className={'db-kpi-value' + (leaseDays !== null && leaseDays <= 60 && current ? ' db-brandc' : '')} style={{ fontSize: 20 }}>{tenant.leaseEnd ? (current ? relDay(tenant.leaseEnd, on).replace(/^in /, '') + (leaseDays! >= 0 ? ' left' : '') : fmtDate(tenant.leaseEnd, { year: true })) : 'Month-to-month'}</span>
          <span className="db-kpi-foot">{tenant.leaseStart ? fmtDate(tenant.leaseStart, { year: true }) : '?'} – {tenant.leaseEnd ? fmtDate(tenant.leaseEnd, { year: true }) : 'open'}</span>
        </div>
        <div className="db-card db-kpi">
          <span className="db-kpi-label">Deposit held</span>
          <span className="db-kpi-value db-num">{fmtMoney(depositLedger(db, tenant).held, { cents: false })}</span>
          <span className="db-kpi-foot">{fmtMoney(paidTotal, { cents: false })} paid all-time</span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div className="db-card db-card-pad">
          <div className="db-card-head"><h2 className="db-h2">Contact &amp; notes</h2></div>
          <dl className="db-dl">
            <dt>Phone</dt><dd>{tenant.phone || <span className="db-faint">—</span>}</dd>
            <dt>Email</dt><dd>{tenant.email || <span className="db-faint">—</span>}</dd>
            <dt>Notes</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{tenant.notes || <span className="db-faint">None</span>}</dd>
          </dl>
          <PortalInvite tenant={tenant} />
        </div>
        <DepositCard tenant={tenant} />
        <div className="db-card db-card-pad">
          <div className="db-card-head">
            <h2 className="db-h2">Issues</h2>
            <button type="button" className="db-btn db-btn-sm" onClick={() => openIssue({ prefill: { propertyId: tenant.propertyId, unitId: tenant.unitId, tenantId: tenant.id } })}><Plus /> Log</button>
          </div>
          {issues.length === 0 ? <div className="db-faint">Nothing logged for this tenant.</div> : (
            <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'minmax(0, 1fr)' }}>
              {issues.map((i) => (
                <Link key={i.id} href={'/propman/maintenance/' + i.id} style={{ display: 'flex', gap: 10, alignItems: 'center', color: 'inherit', textDecoration: 'none' }}>
                  <Wrench size={15} style={{ color: 'var(--db-faint)', flex: 'none' }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.title}</span>
                  <span className={'db-pill ' + (i.status === 'done' ? 'db-pill-muted' : 'db-pill-brand')}>{ISSUE_STATUSES.find((s) => s.id === i.status)?.label}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <LettersCard tenant={tenant} />

      <div>
        <div className="db-card-head" style={{ marginBottom: 6 }}>
          <h2 className="db-h2">Payments</h2>
          {current && <button type="button" className="db-btn db-btn-sm" onClick={() => openTx({ prefill: { kind: 'income', categoryId: line && line.owed > 0 && line.paid >= line.rent ? 'late_fees' : 'rent', propertyId: tenant.propertyId, unitId: (p?.units.length ?? 0) > 1 ? tenant.unitId : undefined, amount: line && line.owed > 0 ? line.owed : unit?.rent, payee: tenant.name, tenantId: tenant.id } })}><Plus /> Record payment</button>}
        </div>
        {payments.length === 0 ? <div className="db-card db-card-pad db-faint">No payments recorded yet.</div> : <TxList txs={payments} properties={db.properties} showProperty={false} />}
      </div>
    </div>
  )
}

const VIA_ICON = { email: Mail, text: MessageSquare, copy: Copy, print: Printer }

/** Notices and letters sent to this tenant, newest first. */
function LettersCard({ tenant }: { tenant: Tenant }) {
  const db = useDB()
  const { openLetter } = useUI()
  const [open, setOpen] = useState<Letter | null>(null)
  const letters = db.letters.filter((l) => l.tenantId === tenant.id).sort((a, b) => b.sentOn.localeCompare(a.sentOn) || b.createdAt - a.createdAt)
  return (
    <div className="db-card db-card-pad">
      <div className="db-card-head">
        <h2 className="db-h2">Letters</h2>
        <button type="button" className="db-btn db-btn-sm" onClick={() => openLetter({ tenantId: tenant.id })}><PenLine /> Write</button>
      </div>
      {letters.length === 0 ? (
        <div className="db-faint">No letters yet. Rent reminders, renewal offers, entry notices and move-out letters are written for you from what’s in your books.</div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {letters.map((l) => {
            const Icon = VIA_ICON[l.via] ?? FileText
            return (
              <button key={l.id} type="button" className="db-letter-row" onClick={() => setOpen(l)}>
                <Icon size={15} style={{ color: 'var(--db-faint)', flex: 'none' }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600 }}>{letterLabel(l.kind)}</span>
                  <span className="db-faint" style={{ display: 'block', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.subject}</span>
                </span>
                <span className="db-faint db-num" style={{ fontSize: 13, flex: 'none' }}>{fmtDate(l.sentOn)}</span>
              </button>
            )
          })}
        </div>
      )}
      {open && <LetterView letter={open} tenant={tenant} onClose={() => setOpen(null)} />}
    </div>
  )
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function PortalInvite({ tenant }: { tenant: Tenant }) {
  const cloud = useCloudStatus()
  if (cloud.state !== 'synced' && cloud.state !== 'saving') {
    return <div className="db-help" style={{ marginTop: 14 }}>Sign in (Settings) to give tenants a portal for repair requests and their lease.</div>
  }
  if (tenant.portalLinked) return <div className="db-help" style={{ marginTop: 14 }}><span className="db-income">●</span> Using the tenant portal.</div>
  if (!tenant.email) return <div className="db-help" style={{ marginTop: 14 }}>Add their email to invite them to the tenant portal.</div>
  const url = window.location.origin + '/propman/portal'
  const msg = 'Hi ' + tenant.name.split(' ')[0] + ', you can now send repair requests and see your lease here: ' + url + ' (sign in with ' + tenant.email + ').'
  const tel = tenant.phone.replace(/[^\d+]/g, '')
  return (
    <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
      <div className="db-help">Not on the tenant portal yet. Send them the link; they sign in with {tenant.email}.</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {tel && <a className="db-btn db-btn-sm" href={'sms:' + tel + '?&body=' + encodeURIComponent(msg)}>Text invite</a>}
        <a className="db-btn db-btn-sm" href={'mailto:' + tenant.email + '?subject=' + encodeURIComponent('Your tenant portal') + '&body=' + encodeURIComponent(msg)}>Email invite</a>
      </div>
    </div>
  )
}
