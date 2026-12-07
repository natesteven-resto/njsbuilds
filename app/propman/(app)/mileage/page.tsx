'use client'

import { useMemo, useState } from 'react'
import { Car, Plus } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { TripForm } from '../../_components/TripForm'
import { useCloudStatus } from '../../_lib/cloud'
import { fmtDate, today } from '../../_lib/dates'
import { fmtMiles, mileageByYear, mileRate, tripValue } from '../../_lib/mileage'
import { fmtMoney } from '../../_lib/money'
import { useDB, useHydrated } from '../../_lib/store'
import type { Trip } from '../../_lib/types'

export default function MileagePage() {
  const db = useDB()
  const hydrated = useHydrated()
  const cloud = useCloudStatus()
  const viewOnly = cloud.role === 'viewer'
  const [sheet, setSheet] = useState<{ edit?: Trip } | null>(null)
  const years = useMemo(() => mileageByYear(db), [db])
  const thisYear = Number(today().slice(0, 4))
  const [year, setYear] = useState<number | null>(null)
  const shownYear = year ?? years[0]?.year ?? thisYear
  const trips = useMemo(() => db.trips.filter((t) => t.date.startsWith(String(shownYear))).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt), [db.trips, shownYear])
  const sum = years.find((y) => y.year === shownYear)

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (db.properties.length === 0) return <EmptyState />

  return (
    <div className="db-page" style={{ gap: 16 }}>
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Mileage</h1>
          <div className="db-sub">Every drive for your rentals is a deduction: {mileRate(thisYear)}&cent; a mile in {thisYear}. Log the trip and it goes on Schedule E line 6.</div>
        </div>
        {!viewOnly && <button type="button" className="db-btn db-btn-primary" onClick={() => setSheet({})}><Plus /> Log a drive</button>}
      </div>

      <div className="db-card db-card-pad" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <div className="db-label">{shownYear} deduction</div>
          <div className="db-num" style={{ fontSize: 28, fontWeight: 700 }}>{fmtMoney(sum?.amount ?? 0)}</div>
        </div>
        <div>
          <div className="db-label">Miles</div>
          <div className="db-num" style={{ fontSize: 20, fontWeight: 600 }}>{fmtMiles(sum?.miles ?? 0)}</div>
        </div>
        <div>
          <div className="db-label">Trips</div>
          <div className="db-num" style={{ fontSize: 20, fontWeight: 600 }}>{sum?.trips ?? 0}</div>
        </div>
        {years.length > 1 && (
          <select className="db-select" style={{ width: 'auto', marginLeft: 'auto' }} value={shownYear} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
            {years.map((y) => <option key={y.year} value={y.year}>{y.year}</option>)}
          </select>
        )}
      </div>

      {trips.length === 0 ? (
        <div className="db-card db-card-pad db-faint" style={{ textAlign: 'center', display: 'grid', gap: 6, justifyItems: 'center' }}>
          <Car />
          No drives logged for {shownYear} yet. Trips to fix things, show a unit, pick up supplies or collect rent all count.
        </div>
      ) : (
        <div className="db-list">
          {trips.map((t) => {
            const p = db.properties.find((x) => x.id === t.propertyId)
            return (
              <button key={t.id} type="button" className="db-li" onClick={() => !viewOnly && setSheet({ edit: t })} disabled={viewOnly}>
                <span className="db-dot" style={{ background: p?.color ?? 'var(--db-faint)' }} />
                <span className="db-li-main">
                  <span className="db-li-title" style={{ display: 'block' }}>{p?.name ?? 'Removed property'}{t.purpose ? ' · ' + t.purpose : ''}</span>
                  <span className="db-li-sub" style={{ display: 'block' }}>{fmtDate(t.date, { year: true })} · {fmtMiles(t.miles)}</span>
                </span>
                <span className="db-li-right db-num">{fmtMoney(tripValue(t))}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="db-help">
        Keep logging as you go; the IRS wants the date, where and why for each trip, and that&rsquo;s what this list is. At tax time, your preparer will also ask for the car&rsquo;s total miles for the year (from the odometer). If you&rsquo;d rather deduct actual car costs (gas, repairs, insurance), ask your preparer first; you can&rsquo;t do both for the same car.
      </div>

      {sheet && <TripForm edit={sheet.edit} onClose={() => setSheet(null)} />}
    </div>
  )
}
