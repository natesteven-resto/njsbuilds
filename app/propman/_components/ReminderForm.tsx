'use client'

import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { today } from '../_lib/dates'
import { addReminder, deleteReminder, updateReminder, useDB } from '../_lib/store'
import { REPEATS, type Reminder, type Repeat } from '../_lib/types'
import { Modal } from './Modal'
import { useUI, type ReminderPrefill } from './ui'

/** One-tap starters for the stuff landlords forget. */
const IDEAS: { title: string; repeat: Repeat }[] = [
  { title: 'Replace furnace filters', repeat: 'quarterly' },
  { title: 'Test smoke + CO detectors', repeat: 'semiannual' },
  { title: 'Insurance renewal', repeat: 'yearly' },
  { title: 'Property tax due', repeat: 'yearly' },
  { title: 'Service furnace / AC', repeat: 'yearly' },
  { title: 'Clean gutters', repeat: 'semiannual' },
  { title: 'Walk-through inspection', repeat: 'yearly' },
  { title: 'Renew rental license', repeat: 'yearly' },
]

export function ReminderForm({ edit, prefill, onClose }: { edit?: Reminder; prefill?: ReminderPrefill; onClose: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const properties = useMemo(() => db.properties.filter((p) => !p.archived), [db.properties])
  const src = edit ?? prefill ?? {}
  const [title, setTitle] = useState(src.title ?? '')
  const [propertyId, setPropertyId] = useState(src.propertyId ?? '')
  const [due, setDue] = useState(src.due ?? today())
  const [repeat, setRepeat] = useState<Repeat>(src.repeat ?? 'none')
  const [notes, setNotes] = useState(src.notes ?? '')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) { setError('What should I remind you about?'); return }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) { setError('Pick a date.'); return }
    const payload = { title: title.trim(), propertyId: propertyId || undefined, unitId: src.unitId, due, repeat, notes: notes.trim() }
    if (edit) {
      updateReminder(edit.id, payload)
      toast('Reminder updated')
    } else {
      addReminder(payload)
      toast('Reminder set')
    }
    onClose()
  }

  return (
    <Modal title={edit ? 'Edit reminder' : 'New reminder'} onClose={onClose}>
      <form className="db-form" onSubmit={submit}>
        <div className="db-field">
          <label className="db-label" htmlFor="r-title">Remind me to</label>
          <input id="r-title" data-autofocus className="db-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Replace furnace filters" autoComplete="off" />
          {!edit && !title && (
            <div className="db-chips" style={{ marginTop: 8 }}>
              {IDEAS.map((i) => <button key={i.title} type="button" className="db-chip db-chip-sm" onClick={() => { setTitle(i.title); setRepeat(i.repeat) }}>{i.title}</button>)}
            </div>
          )}
        </div>
        <div className="db-field">
          <span className="db-label">For</span>
          <div className="db-chips">
            <button type="button" className="db-chip" aria-pressed={!propertyId} onClick={() => setPropertyId('')}>All properties</button>
            {properties.map((p) => (
              <button key={p.id} type="button" className="db-chip" aria-pressed={propertyId === p.id} onClick={() => setPropertyId(p.id)}>
                <span className="db-dot" style={{ background: p.color }} />{p.name}
              </button>
            ))}
          </div>
        </div>
        <div className="db-grid2">
          <div className="db-field"><label className="db-label" htmlFor="r-due">{edit && edit.repeat !== 'none' ? 'Next due' : 'Due'}</label><input id="r-due" type="date" className="db-input db-num" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          <div className="db-field">
            <label className="db-label" htmlFor="r-rep">Repeats</label>
            <select id="r-rep" className="db-select" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
              {REPEATS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="r-notes">Notes</label>
          <textarea id="r-notes" className="db-input db-textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Filter sizes, who to call, account numbers live elsewhere" />
        </div>
        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: '1 1 160px', height: 44 }}><Check /> {edit ? 'Save changes' : 'Set reminder'}</button>
          <button type="button" className="db-btn" style={{ height: 44 }} onClick={onClose}>Cancel</button>
          {edit && !confirmDelete && <button type="button" className="db-btn db-btn-ghost" style={{ height: 44 }} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</button>}
          {edit && confirmDelete && <button type="button" className="db-btn db-btn-danger" style={{ height: 44 }} onClick={() => { deleteReminder(edit.id); toast('Reminder deleted'); onClose() }}>Yes, delete it</button>}
        </div>
      </form>
    </Modal>
  )
}
