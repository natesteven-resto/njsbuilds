'use client'
import { SectionTabs } from '../../_components/SectionTabs'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { AlertTriangle, CalendarClock, CheckCircle2, Plus, Wrench } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { useUI } from '../../_components/ui'
import { unitName } from '../../_lib/agenda'
import { fmtDate, relDay, today } from '../../_lib/dates'
import { fmtMoney } from '../../_lib/money'
import { useDB, useHydrated } from '../../_lib/store'
import { ISSUE_KINDS, ISSUE_STATUSES, type Issue, type IssueStatus } from '../../_lib/types'

type Filter = 'active' | IssueStatus | 'all'

export default function MaintenancePage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { openIssue } = useUI()
  const [filter, setFilter] = useState<Filter>('active')
  const [propertyId, setPropertyId] = useState('')
  const on = today()

  const list = useMemo(() => {
    const rank = (i: Issue) => (i.status === 'done' ? 3 : i.priority === 'urgent' ? 0 : i.status === 'scheduled' ? 1 : 2)
    return db.issues
      .filter((i) => (filter === 'all' ? true : filter === 'active' ? i.status !== 'done' : i.status === filter))
      .filter((i) => !propertyId || i.propertyId === propertyId)
      .sort((a, b) => rank(a) - rank(b) || (filter === 'done' || filter === 'all' ? (b.resolvedOn ?? b.reportedOn).localeCompare(a.resolvedOn ?? a.reportedOn) : a.reportedOn.localeCompare(b.reportedOn)))
  }, [db.issues, filter, propertyId])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (db.properties.length === 0) return <EmptyState />

  const count = (f: Filter) => db.issues.filter((i) => (f === 'all' ? true : f === 'active' ? i.status !== 'done' : i.status === f)).length
  const spent = (i: Issue) => i.transactionIds.reduce((a, id) => a + (db.transactions.find((t) => t.id === id)?.amount ?? 0), 0)

  return (
    <div className="db-page">
      <SectionTabs group="maintenance" />
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Maintenance</h1>
          <div className="db-sub">Repairs, incidents, complaints and turnovers. {count('active')} open.</div>
        </div>
        <button type="button" className="db-btn db-btn-primary" onClick={() => openIssue({ prefill: propertyId ? { propertyId } : undefined })}><Plus /> Log an issue</button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="db-seg db-seg-scroll" role="group" aria-label="Status">
          {(['active', 'open', 'scheduled', 'waiting', 'done', 'all'] as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === 'active' ? 'Active' : f === 'all' ? 'All' : ISSUE_STATUSES.find((s) => s.id === f)?.label} <span className="db-faint db-num">{count(f)}</span>
            </button>
          ))}
        </div>
        {db.properties.length > 1 && (
          <select className="db-select" style={{ width: 'auto', height: 38 }} value={propertyId} onChange={(e) => setPropertyId(e.target.value)} aria-label="Property">
            <option value="">All properties</option>
            {db.properties.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
      </div>

      {list.length === 0 ? (
        <div className="db-card db-allclear"><CheckCircle2 /><div style={{ fontWeight: 650, color: 'var(--db-text)' }}>{filter === 'active' ? 'Nothing open.' : 'Nothing here.'}</div><div>When a tenant calls about something, log it so there&rsquo;s a record.</div></div>
      ) : (
        <div className="db-list">
          {list.map((i) => {
            const p = db.properties.find((x) => x.id === i.propertyId)
            const u = p?.units.find((x) => x.id === i.unitId)
            const cost = spent(i)
            const Icon = i.status === 'done' ? CheckCircle2 : i.priority === 'urgent' ? AlertTriangle : i.status === 'scheduled' ? CalendarClock : Wrench
            const color = i.status === 'done' ? 'var(--db-income)' : i.priority === 'urgent' ? 'var(--db-expense)' : i.status === 'scheduled' ? 'var(--db-info)' : 'var(--db-brand)'
            return (
              <Link key={i.id} href={'/propman/maintenance/' + i.id} className="db-li">
                <Icon size={18} style={{ color, flex: 'none' }} />
                <span className="db-li-main">
                  <span className="db-li-title" style={{ display: 'block', textDecoration: i.status === 'done' ? 'none' : undefined }}>{i.title}</span>
                  <span className="db-li-sub" style={{ display: 'block' }}>
                    {p && <i className="db-dot" style={{ background: p.color, marginRight: 6, verticalAlign: 1 }} />}
                    {p ? unitName(p, u) : 'Unknown property'} &middot; {ISSUE_KINDS.find((k) => k.id === i.kind)?.label}
                    {i.vendor ? ' · ' + i.vendor : ''}
                  </span>
                </span>
                <span className="db-li-right">
                  <span className="db-muted" style={{ display: 'block' }}>
                    {i.status === 'done' ? 'Done ' + fmtDate(i.resolvedOn ?? i.reportedOn) : i.status === 'scheduled' && i.scheduledFor ? relDay(i.scheduledFor, on) : 'Reported ' + fmtDate(i.reportedOn)}
                  </span>
                  {cost > 0 && <span className="db-num db-expense" style={{ display: 'block' }}>{fmtMoney(cost, { cents: false })}</span>}
                </span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
