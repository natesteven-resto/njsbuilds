'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { BellRing, CalendarClock, Check, CheckCircle2, ChevronRight, DoorOpen, PenLine, FileClock, Landmark, PiggyBank, Plus, Wallet, Wrench, type LucideIcon, FolderOpen } from 'lucide-react'
import { EmptyState } from '../_components/EmptyState'
import { useUI } from '../_components/ui'
import { buildAgenda, upcoming, type AgendaItem, type AgendaKind } from '../_lib/agenda'
import { addDays, fmtDate, monthKey, monthLabel, today } from '../_lib/dates'
import { lastLetter } from '../_lib/letters'
import { fmtMoney, pct } from '../_lib/money'
import { isManaged, occupancy, rentStatus } from '../_lib/reports'
import { completeReminder, setFeeWaived, undoCompleteReminder, useDB, useHydrated } from '../_lib/store'

const ICONS: Record<AgendaKind, LucideIcon> = { rent: Wallet, lease: FileClock, issue: Wrench, reminder: BellRing, vacancy: DoorOpen, deposit: PiggyBank, loan: Landmark, files: FolderOpen }

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function TodayPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { openTx, openTenant, openIssue, openReminder, openLetter, toast } = useUI()
  const [showAll, setShowAll] = useState(false)
  const on = today()

  const agenda = useMemo(() => buildAgenda(db, on), [db, on])
  const week = useMemo(() => upcoming(db, 14, on), [db, on])
  const rent = useMemo(() => rentStatus(db, monthKey(on)), [db, on])
  const properties = db.properties.filter((p) => !p.archived)
  // Doors a management company runs aren't yours to fill, so they're counted on their own.
  const selfRun = properties.filter((p) => !isManaged(p))
  const doors = selfRun.reduce((a, p) => a + p.units.length, 0)
  const occupied = selfRun.reduce((a, p) => a + occupancy(p, db.tenants).occupied, 0)
  const managedDoors = properties.reduce((a, p) => a + (isManaged(p) ? p.units.length : 0), 0)
  const openIssues = db.issues.filter((i) => i.status !== 'done').length

  if (!hydrated) {
    return <div style={{ display: 'grid', gap: 12 }}><div className="db-skel" style={{ height: 36, width: 220 }} /><div className="db-skel" style={{ height: 64 }} /><div className="db-skel" style={{ height: 64 }} /><div className="db-skel" style={{ height: 64 }} /></div>
  }
  if (properties.length === 0) return <EmptyState />

  const needs = agenda.filter((a) => a.tone !== 'info')
  const fyi = agenda.filter((a) => a.tone === 'info')
  const shown = showAll ? agenda : needs

  const done = (item: AgendaItem) => {
    const r = item.reminder
    if (!r) return
    completeReminder(r.id, on)
    toast(r.repeat === 'none' ? 'Done — nice.' : 'Done. Next one is set.', { label: 'Undo', onClick: () => undoCompleteReminder(r) })
  }

  const actions = (item: AgendaItem) => {
    switch (item.kind) {
      case 'rent': {
        const l = item.rent!
        const month = l.due.slice(0, 7)
        const waive = () => {
          setFeeWaived(l.tenant.id, month, true)
          toast('Late fee waived', { label: 'Undo', onClick: () => setFeeWaived(l.tenant.id, month, false) })
        }
        return <>
          <button type="button" className="db-btn db-btn-sm" onClick={() => openTx({ prefill: { kind: 'income', categoryId: l.paid >= l.rent ? 'late_fees' : 'rent', propertyId: l.property.id, unitId: l.property.units.length > 1 ? l.unit.id : undefined, amount: l.owed, payee: l.tenant.name, tenantId: l.tenant.id } })}><Plus /> Record payment</button>
          {(l.state === 'late' || l.state === 'partial') && (() => {
            const sent = db.letters.find((x) => x.tenantId === l.tenant.id && x.kind === 'late' && x.month === month)
            return <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => openLetter({ tenantId: l.tenant.id, kind: 'late' })}><PenLine /> {sent ? 'Reminded ' + fmtDate(sent.sentOn) : 'Send reminder'}</button>
          })()}
          {l.fee > 0 && <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={waive}>Waive fee</button>}
        </>
      }
      case 'lease': {
        const tenantId = item.id.slice('lease:'.length)
        const sent = lastLetter(db, tenantId, 'renewal', item.date ? addDays(item.date, -120) : undefined)
        return <>
          <button type="button" className="db-btn db-btn-sm" onClick={() => openLetter({ tenantId, kind: 'renewal' })}><PenLine /> {sent ? 'Offer sent ' + fmtDate(sent.sentOn) : 'Offer renewal'}</button>
          {item.href && <Link href={item.href} className="db-btn db-btn-ghost db-btn-sm" aria-label="Open">Open <ChevronRight /></Link>}
        </>
      }
      case 'reminder':
        return <>
          <button type="button" className="db-btn db-btn-sm" onClick={() => done(item)}><Check /> Done</button>
          <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => openReminder({ edit: item.reminder })}>Edit</button>
        </>
      case 'vacancy':
        return <button type="button" className="db-btn db-btn-sm" onClick={() => openTenant({ prefill: { propertyId: item.property?.id, unitId: item.id.slice('vacant:'.length) } })}><Plus /> Add tenant</button>
      default:
        return item.href ? <Link href={item.href} className="db-btn db-btn-ghost db-btn-sm" aria-label="Open">Open <ChevronRight /></Link> : null
    }
  }

  return (
    <div className="db-page">
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">{greeting()}</h1>
          <div className="db-sub">
            {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} &middot;{' '}
            {needs.length === 0 ? 'Nothing needs you right now.' : needs.length === 1 ? '1 thing needs you.' : needs.length + ' things need you.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="db-btn" onClick={() => openIssue()}><Wrench /> Log an issue</button>
          <button type="button" className="db-btn" onClick={() => openReminder()}><BellRing /> Reminder</button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))', gap: 10 }}>
        <Link href="/propman/books" className="db-card db-kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className="db-kpi-label">Rent &middot; {monthLabel(monthKey(on), { year: false })}</span>
          <span className="db-kpi-value db-num">{fmtMoney(rent.collected, { cents: false })}</span>
          <div className="db-progress" style={{ marginTop: 6 }}><div style={{ width: Math.min(100, pct(rent.collected, rent.expected)) + '%' }} /></div>
          <span className="db-kpi-foot">{rent.unitsPaid}/{rent.unitsExpected} paid &middot; {fmtMoney(rent.expected, { cents: false })} expected</span>
        </Link>
        <Link href="/propman/maintenance" className="db-card db-kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className="db-kpi-label">Open issues</span>
          <span className={'db-kpi-value db-num' + (openIssues ? ' db-brandc' : '')}>{openIssues}</span>
          <span className="db-kpi-foot">{db.issues.filter((i) => i.status !== 'done' && i.priority === 'urgent').length} urgent</span>
        </Link>
        <Link href="/propman/properties" className="db-card db-kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className="db-kpi-label">{doors ? 'Occupied' : 'Managed'}</span>
          <span className="db-kpi-value db-num">{doors ? occupied + '/' + doors : managedDoors}</span>
          <span className="db-kpi-foot">{[
            doors ? (doors - occupied === 0 ? 'Every door rented' : doors - occupied + ' vacant') : (managedDoors === 1 ? 'door' : 'doors') + ' run by a manager',
            doors && managedDoors ? managedDoors + ' managed' : '',
          ].filter(Boolean).join(' \u00b7 ')}</span>
        </Link>
      </div>

      <section>
        <div className="db-card-head" style={{ marginBottom: 10 }}>
          <h2 className="db-h2">Needs you</h2>
          {fyi.length > 0 && <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Only what needs me' : 'Show ' + fyi.length + ' more FYI'}</button>}
        </div>
        {shown.length === 0 ? (
          <div className="db-card db-allclear"><CheckCircle2 /><div style={{ fontWeight: 650, color: 'var(--db-text)' }}>All caught up.</div><div>Rent is in, nothing is broken, nothing is due this week.</div></div>
        ) : (
          <div className="db-agenda">
            {shown.map((item) => {
              const Icon = ICONS[item.kind]
              return (
                <div key={item.id} className="db-ag" data-tone={item.tone}>
                  <span className="db-ag-icon"><Icon /></span>
                  <div className="db-ag-main">
                    {item.href && item.kind !== 'vacancy' ? <Link href={item.href} className="db-ag-title" style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}>{item.title}</Link> : <div className="db-ag-title">{item.title}</div>}
                    <div className="db-ag-detail">{item.property && <i className="db-dot" style={{ background: item.property.color, marginRight: 6, verticalAlign: 1 }} />}{item.detail}</div>
                  </div>
                  <div className="db-ag-actions">{actions(item)}</div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section>
        <div className="db-card-head" style={{ marginBottom: 10 }}>
          <h2 className="db-h2">Next two weeks</h2>
          <Link href="/propman/schedule" className="db-btn db-btn-ghost db-btn-sm">Reminders <ChevronRight /></Link>
        </div>
        {week.length === 0 ? <div className="db-card db-card-pad db-faint">Nothing on the calendar.</div> : (
          <div className="db-list">
            {week.map((w, i) => {
              const Icon = ICONS[w.kind] ?? CalendarClock
              const body = (
                <>
                  <span className="db-num" style={{ width: 52, flex: 'none', color: 'var(--db-muted)', fontSize: 13 }}>{fmtDate(w.date)}</span>
                  <Icon size={16} style={{ color: 'var(--db-faint)', flex: 'none' }} />
                  <span className="db-li-main"><span className="db-li-title" style={{ display: 'block', fontWeight: 550 }}>{w.title}</span><span className="db-li-sub" style={{ display: 'block' }}>{w.detail}</span></span>
                </>
              )
              return w.href ? <Link key={i} href={w.href} className="db-li">{body}</Link> : <div key={i} className="db-li" style={{ cursor: 'default' }}>{body}</div>
            })}
          </div>
        )}
      </section>
    </div>
  )
}
