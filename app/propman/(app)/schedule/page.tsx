'use client'
import { SectionTabs } from '../../_components/SectionTabs'

import { useMemo, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { useUI } from '../../_components/ui'
import { addMonths, daysBetween, fmtDate, relDay, today } from '../../_lib/dates'
import { completeReminder, undoCompleteReminder, useDB, useHydrated } from '../../_lib/store'
import { REPEATS, type Reminder } from '../../_lib/types'

function bucket(r: Reminder, on: string): string {
  const d = daysBetween(on, r.due)
  if (d < 0) return 'Overdue'
  if (d <= 7) return 'This week'
  if (d <= 31) return 'This month'
  return 'Later'
}
const ORDER = ['Overdue', 'This week', 'This month', 'Later']

export default function SchedulePage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { openReminder, toast } = useUI()
  const [showDone, setShowDone] = useState(false)
  const on = today()

  const active = useMemo(() => db.reminders.filter((r) => !(r.repeat === 'none' && r.completed.length > 0)).sort((a, b) => a.due.localeCompare(b.due)), [db.reminders])
  const done = useMemo(() => db.reminders.filter((r) => r.repeat === 'none' && r.completed.length > 0), [db.reminders])
  const groups = useMemo(() => {
    const m = new Map<string, Reminder[]>()
    for (const r of active) { const b = bucket(r, on); m.set(b, [...(m.get(b) ?? []), r]) }
    return ORDER.filter((k) => m.has(k)).map((k) => [k, m.get(k)!] as const)
  }, [active, on])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (db.properties.length === 0) return <EmptyState />

  const complete = (r: Reminder) => {
    completeReminder(r.id, on)
    toast(r.repeat === 'none' ? 'Done.' : 'Done. Next: ' + fmtDate(nextDue(r, on)), { label: 'Undo', onClick: () => undoCompleteReminder(r) })
  }

  const row = (r: Reminder) => {
    const p = r.propertyId ? db.properties.find((x) => x.id === r.propertyId) : undefined
    const overdue = r.due < on
    const isDone = r.repeat === 'none' && r.completed.length > 0
    return (
      <div key={r.id} className="db-li" style={{ cursor: 'default' }}>
        {!isDone ? <button type="button" className="db-check" onClick={() => complete(r)} aria-label={'Mark ' + r.title + ' done'}><Check /></button> : <span className="db-check" style={{ borderColor: 'var(--db-income)', color: 'var(--db-income)' }}><Check /></span>}
        <button type="button" className="db-li-main" onClick={() => openReminder({ edit: r })} style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
          <span className="db-li-title" style={{ display: 'block', textDecoration: isDone ? 'line-through' : undefined, opacity: isDone ? .6 : 1 }}>{r.title}</span>
          <span className="db-li-sub" style={{ display: 'block' }}>
            {p ? <><i className="db-dot" style={{ background: p.color, marginRight: 6, verticalAlign: 1, display: 'inline-block' }} />{p.name}</> : 'All properties'}
            {r.repeat !== 'none' ? ' \u00b7 ' + REPEATS.find((x) => x.id === r.repeat)?.label.toLowerCase() : ''}
            {r.notes ? ' · ' + r.notes : ''}
          </span>
        </button>
        <span className="db-li-right">
          {isDone ? <span className="db-faint">Done {fmtDate(r.completed[r.completed.length - 1])}</span> : (
            <>
              <span className={'db-num ' + (overdue ? 'db-expense' : '')} style={{ display: 'block', fontWeight: 600 }}>{fmtDate(r.due)}</span>
              <span className="db-faint" style={{ display: 'block' }}>{relDay(r.due, on)}</span>
            </>
          )}
        </span>
      </div>
    )
  }

  return (
    <div className="db-page" style={{ maxWidth: 860 }}>
      <SectionTabs group="maintenance" />
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Reminders</h1>
          <div className="db-sub">Recurring upkeep and one-off reminders. Check one off and the next one is set automatically.</div>
        </div>
        <button type="button" className="db-btn db-btn-primary" onClick={() => openReminder()}><Plus /> New reminder</button>
      </div>

      {active.length === 0 ? (
        <div className="db-card db-card-pad">
          <div style={{ fontWeight: 650, marginBottom: 4 }}>No reminders yet.</div>
          <div className="db-muted" style={{ marginBottom: 12 }}>Start with the stuff that&rsquo;s easy to forget: furnace filters, smoke detectors, insurance renewals.</div>
          <button type="button" className="db-btn" onClick={() => openReminder()}><Plus /> Add one</button>
        </div>
      ) : groups.map(([label, items]) => (
        <section key={label}>
          <h2 className="db-h2" style={{ marginBottom: 8, color: label === 'Overdue' ? 'var(--db-expense)' : undefined }}>{label}</h2>
          <div className="db-list">{items.map(row)}</div>
        </section>
      ))}

      {done.length > 0 && (
        <section>
          <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => setShowDone((x) => !x)}>{showDone ? 'Hide' : 'Show'} {done.length} completed</button>
          {showDone && <div className="db-list" style={{ marginTop: 8 }}>{done.map(row)}</div>}
        </section>
      )}
    </div>
  )
}

function nextDue(r: Reminder, on: string): string {
  const months = REPEATS.find((x) => x.id === r.repeat)?.months ?? 0
  if (!months) return r.due
  let due = addMonths(r.due, months)
  while (due <= on) due = addMonths(due, months)
  return due
}
