'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { useUI } from '../../_components/ui'
import { initials, tenantLabel } from '../../_lib/agenda'
import { daysBetween, fmtDate, monthKey, today } from '../../_lib/dates'
import { fmtMoney } from '../../_lib/money'
import { isCurrentTenant, rentLines } from '../../_lib/reports'
import { useDB, useHydrated } from '../../_lib/store'

const STATE_LABEL = { paid: 'Paid', partial: 'Partial', upcoming: 'Not due yet', due: 'Due', late: 'Late' } as const

export default function TenantsPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { openTenant } = useUI()
  const [view, setView] = useState<'current' | 'past'>('current')
  const [q, setQ] = useState('')
  const on = today()

  const lines = useMemo(() => new Map(rentLines(db, monthKey(on), on).map((l) => [l.tenant.id, l])), [db, on])
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return db.tenants
      .filter((t) => (view === 'current' ? isCurrentTenant(t, on) : !isCurrentTenant(t, on)))
      .filter((t) => !needle || (t.name + ' ' + t.email + ' ' + t.phone + ' ' + tenantLabel(t, db)).toLowerCase().includes(needle))
      .sort((a, b) => tenantLabel(a, db).localeCompare(tenantLabel(b, db)))
  }, [db, view, q, on])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (db.properties.length === 0) return <EmptyState />

  const current = db.tenants.filter((t) => isCurrentTenant(t, on)).length
  const past = db.tenants.length - current

  return (
    <div className="db-page">
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Tenants</h1>
          <div className="db-sub">{current} current &middot; {past} past</div>
        </div>
        <button type="button" className="db-btn db-btn-primary" onClick={() => openTenant()}><Plus /> Add tenant</button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="db-seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={view === 'current'} onClick={() => setView('current')}>Current</button>
          <button type="button" aria-pressed={view === 'past'} onClick={() => setView('past')}>Past</button>
        </div>
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 360 }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--db-faint)' }} />
          <input className="db-input" style={{ paddingLeft: 36, height: 40 }} placeholder="Search name, phone, unit" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tenants" />
        </div>
      </div>

      {list.length === 0 ? (
        <div className="db-card db-card-pad db-faint">{view === 'current' ? 'No current tenants yet. Add one to start tracking rent and leases.' : 'No past tenants.'}</div>
      ) : (
        <div className="db-list">
          {list.map((t) => {
            const p = db.properties.find((x) => x.id === t.propertyId)
            const line = lines.get(t.id)
            const leaseDays = t.leaseEnd ? daysBetween(on, t.leaseEnd) : null
            return (
              <Link key={t.id} href={'/propman/tenants/' + t.id} className="db-li">
                <span className="db-avatar" style={{ background: p?.color ?? 'var(--db-muted)' }}>{initials(t.name)}</span>
                <span className="db-li-main">
                  <span className="db-li-title" style={{ display: 'block' }}>{t.name}</span>
                  <span className="db-li-sub" style={{ display: 'block' }}>
                    {tenantLabel(t, db)}
                    {view === 'current'
                      ? (t.leaseEnd ? ' · lease ends ' + fmtDate(t.leaseEnd) : ' · month-to-month')
                      : t.moveOut ? ' · moved out ' + fmtDate(t.moveOut, { year: true }) : ''}
                  </span>
                </span>
                <span className="db-li-right">
                  {line && (
                    <span className={'db-pill ' + (line.state === 'paid' ? 'db-pill-income' : line.state === 'late' || line.state === 'partial' ? 'db-pill-expense' : 'db-pill-muted')}>
                      {STATE_LABEL[line.state]}{line.state !== 'paid' && line.state !== 'upcoming' ? ' · ' + fmtMoney(line.rent - line.paid, { cents: false }) : ''}
                    </span>
                  )}
                  {leaseDays !== null && leaseDays <= 60 && view === 'current' && <span className="db-pill db-pill-brand" style={{ marginLeft: 6 }}>{leaseDays < 0 ? 'Lease expired' : 'Renewal'}</span>}
                </span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
