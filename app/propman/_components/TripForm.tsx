'use client'

import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { today } from '../_lib/dates'
import { fmtMoney } from '../_lib/money'
import { lastMiles, mileRate } from '../_lib/mileage'
import { addTrip, deleteTrip, restoreTrip, updateTrip, useDB } from '../_lib/store'
import type { Trip } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'

const WHY = ['Repair', 'Supply run', 'Showing', 'Inspection', 'Collect rent', 'Meet a contractor', 'Bank or city office']

/** Log a drive (or change one). Miles fill in from the last trip to the same property. */
export function TripForm({ edit, onClose }: { edit?: Trip; onClose: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const properties = useMemo(() => db.properties.filter((p) => !p.archived), [db.properties])
  const first = edit?.propertyId ?? db.settings.lastPropertyId ?? (properties.length === 1 ? properties[0].id : '')
  const [propertyId, setPropertyId] = useState(properties.some((p) => p.id === first) ? first : '')
  const [date, setDate] = useState(edit?.date ?? today())
  const [miles, setMiles] = useState(edit ? String(edit.miles) : String(propertyId ? lastMiles(db, propertyId) ?? '' : ''))
  const [purpose, setPurpose] = useState(edit?.purpose ?? '')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const n = Number(miles.replace(/[^\d.]/g, ''))
  const rate = mileRate(Number(date.slice(0, 4)) || new Date().getFullYear())

  const pickProperty = (id: string) => {
    setPropertyId(id)
    if (!edit) { const m = lastMiles(db, id); setMiles(m ? String(m) : '') }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!propertyId) { setError('Which property was the drive for?'); return }
    if (!n || n <= 0) { setError('How many miles, there and back?'); return }
    if (n > 2000) { setError('That’s a lot of miles for one trip. Check the number.'); return }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Pick a date.'); return }
    const payload = { propertyId, date, miles: Math.round(n * 10) / 10, purpose: purpose.trim() }
    if (edit) {
      updateTrip(edit.id, payload)
      toast('Trip updated')
    } else {
      const t = addTrip(payload)
      toast('Logged ' + payload.miles + ' miles · ' + fmtMoney(Math.round(payload.miles * rate)) + ' deduction', { label: 'Undo', onClick: () => deleteTrip(t.id) })
    }
    onClose()
  }

  return (
    <Modal title={edit ? 'Edit trip' : 'Log a drive'} onClose={onClose}>
      <form className="db-form" onSubmit={submit}>
        <div className="db-field">
          <span className="db-label">To</span>
          <div className="db-chips">
            {properties.map((p) => (
              <button key={p.id} type="button" className="db-chip" aria-pressed={propertyId === p.id} onClick={() => pickProperty(p.id)}>
                <span className="db-dot" style={{ background: p.color }} />{p.name}
              </button>
            ))}
          </div>
        </div>
        <div className="db-grid2">
          <div className="db-field">
            <label className="db-label" htmlFor="tr-miles">Miles, there and back</label>
            <input id="tr-miles" className="db-input db-num" inputMode="decimal" value={miles} onChange={(e) => setMiles(e.target.value)} placeholder="18" autoComplete="off" />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="tr-date">Date</label>
            <input id="tr-date" type="date" className="db-input db-num" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="tr-why">What for</label>
          <input id="tr-why" className="db-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Fixed the dishwasher" autoComplete="off" />
          {!purpose && (
            <div className="db-chips" style={{ marginTop: 8 }}>
              {WHY.map((w) => <button key={w} type="button" className="db-chip db-chip-sm" onClick={() => setPurpose(w)}>{w}</button>)}
            </div>
          )}
        </div>
        <div className="db-help">
          {n > 0 ? <>Worth <b>{fmtMoney(Math.round(n * rate))}</b> off your taxable rent at the IRS rate of {rate}&cent; a mile. </> : <>Deducted at the IRS rate of {rate}&cent; a mile. </>}
          Parking and tolls go in separately as Auto &amp; travel expenses.
        </div>
        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: '1 1 160px', height: 44 }}><Check /> {edit ? 'Save changes' : 'Log it'}</button>
          <button type="button" className="db-btn" style={{ height: 44 }} onClick={onClose}>Cancel</button>
          {edit && !confirmDelete && <button type="button" className="db-btn db-btn-ghost" style={{ height: 44 }} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</button>}
          {edit && confirmDelete && <button type="button" className="db-btn db-btn-danger" style={{ height: 44 }} onClick={() => { const gone = deleteTrip(edit.id); if (gone) toast('Trip deleted', { label: 'Undo', onClick: () => restoreTrip(gone) }); onClose() }}>Yes, delete it</button>}
        </div>
      </form>
    </Modal>
  )
}
