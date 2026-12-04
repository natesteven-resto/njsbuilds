'use client'

import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { today } from '../_lib/dates'
import { currentTenant } from '../_lib/reports'
import { addIssue, deleteIssue, updateIssue, useDB } from '../_lib/store'
import { ISSUE_KINDS, ISSUE_STATUSES, type Issue, type IssueKind, type IssuePriority, type IssueStatus } from '../_lib/types'
import { Modal } from './Modal'
import { useUI, type IssuePrefill } from './ui'

interface Draft {
  title: string; details: string; kind: IssueKind; priority: IssuePriority; status: IssueStatus
  propertyId: string; unitId: string; reportedOn: string; scheduledFor: string; vendor: string
}

export function IssueForm({ edit, prefill, onClose, onSaved }: { edit?: Issue; prefill?: IssuePrefill; onClose: () => void; onSaved?: (i: Issue) => void }) {
  const db = useDB()
  const { toast } = useUI()
  const properties = useMemo(() => db.properties.filter((p) => !p.archived), [db.properties])
  const [d, setD] = useState<Draft>(() => {
    const src = edit ?? prefill ?? {}
    return {
      title: src.title ?? '', details: src.details ?? '', kind: src.kind ?? 'repair', priority: src.priority ?? 'normal', status: src.status ?? 'open',
      propertyId: src.propertyId ?? db.settings.lastPropertyId ?? properties[0]?.id ?? '', unitId: src.unitId ?? '',
      reportedOn: src.reportedOn ?? today(), scheduledFor: src.scheduledFor ?? '', vendor: src.vendor ?? '',
    }
  })
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const property = properties.find((p) => p.id === d.propertyId)

  // Your vendors first, then anyone else you've used for repairs.
  const vendors = useMemo(() => {
    const set = new Set<string>(db.vendors.map((v) => v.name).sort())
    for (const i of db.issues) if (i.vendor.trim()) set.add(i.vendor.trim())
    for (const t of db.transactions) if (t.kind === 'expense' && (t.categoryId === 'repairs' || t.categoryId === 'cleaning_maintenance')) set.add(t.payee.trim())
    return [...set].filter(Boolean)
  }, [db.vendors, db.issues, db.transactions])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!d.title.trim()) { setError('What’s the problem? Give it a short title.'); return }
    if (!d.propertyId) { setError('Pick a property.'); return }
    const status: IssueStatus = d.status === 'open' && d.scheduledFor ? 'scheduled' : d.status
    const tenant = d.unitId ? currentTenant(db.tenants, d.unitId) : undefined
    const payload = {
      title: d.title.trim(), details: d.details.trim(), kind: d.kind, priority: d.priority, status,
      propertyId: d.propertyId, unitId: d.unitId || undefined, tenantId: edit?.tenantId ?? prefill?.tenantId ?? tenant?.id,
      reportedOn: d.reportedOn || today(), scheduledFor: d.scheduledFor || undefined, vendor: d.vendor.trim(),
      resolvedOn: status === 'done' ? (edit?.resolvedOn ?? today()) : undefined,
    }
    if (edit) {
      updateIssue(edit.id, payload)
      onSaved?.({ ...edit, ...payload })
      toast('Saved')
    } else {
      const i = addIssue(payload)
      onSaved?.(i)
      toast('Logged “' + i.title + '”')
    }
    onClose()
  }

  return (
    <Modal title={edit ? 'Edit issue' : 'Log an issue'} onClose={onClose}>
      <form className="db-form" onSubmit={submit}>
        <div className="db-chips" role="group" aria-label="Kind">
          {ISSUE_KINDS.map((k) => <button key={k.id} type="button" className="db-chip db-chip-sm" aria-pressed={d.kind === k.id} onClick={() => patch({ kind: k.id })}>{k.label}</button>)}
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="i-title">What happened?</label>
          <input id="i-title" data-autofocus className="db-input" value={d.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Kitchen sink is draining slow" autoComplete="off" />
        </div>
        <div className="db-field">
          <span className="db-label">Where</span>
          <div className="db-chips">
            {properties.map((p) => (
              <button key={p.id} type="button" className="db-chip" aria-pressed={d.propertyId === p.id} onClick={() => patch({ propertyId: p.id, unitId: '' })}>
                <span className="db-dot" style={{ background: p.color }} />{p.name}
              </button>
            ))}
          </div>
          {property && property.units.length > 1 && (
            <div className="db-chips" style={{ marginTop: 8 }}>
              <button type="button" className="db-chip db-chip-sm" aria-pressed={!d.unitId} onClick={() => patch({ unitId: '' })}>Whole property</button>
              {property.units.map((u) => <button key={u.id} type="button" className="db-chip db-chip-sm" aria-pressed={d.unitId === u.id} onClick={() => patch({ unitId: u.id })}>{u.label}</button>)}
            </div>
          )}
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="i-details">Details</label>
          <textarea id="i-details" className="db-input db-textarea" rows={3} value={d.details} onChange={(e) => patch({ details: e.target.value })} placeholder="What the tenant said, what you saw, access instructions…" />
        </div>
        <div className="db-grid2">
          <div className="db-field">
            <span className="db-label">Priority</span>
            <div className="db-seg" role="group" aria-label="Priority">
              {(['low', 'normal', 'urgent'] as IssuePriority[]).map((p) => <button key={p} type="button" aria-pressed={d.priority === p} className={d.priority === p && p === 'urgent' ? 'db-expense' : ''} onClick={() => patch({ priority: p })}>{p[0].toUpperCase() + p.slice(1)}</button>)}
            </div>
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="i-status">Status</label>
            <select id="i-status" className="db-select" value={d.status} onChange={(e) => patch({ status: e.target.value as IssueStatus })}>
              {ISSUE_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
        </div>
        <div className="db-grid2">
          <div className="db-field"><label className="db-label" htmlFor="i-rep">Reported</label><input id="i-rep" type="date" className="db-input db-num" value={d.reportedOn} onChange={(e) => patch({ reportedOn: e.target.value })} /></div>
          <div className="db-field"><label className="db-label" htmlFor="i-sched">Scheduled for</label><input id="i-sched" type="date" className="db-input db-num" value={d.scheduledFor} onChange={(e) => patch({ scheduledFor: e.target.value })} /></div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="i-vendor">Who&rsquo;s handling it</label>
          <input id="i-vendor" className="db-input" list="db-vendors" value={d.vendor} onChange={(e) => patch({ vendor: e.target.value })} placeholder="Me, or a plumber / handyman" autoComplete="off" />
          <datalist id="db-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
        </div>

        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: '1 1 160px', height: 44 }}><Check /> {edit ? 'Save changes' : 'Log it'}</button>
          <button type="button" className="db-btn" style={{ height: 44 }} onClick={onClose}>Cancel</button>
          {edit && !confirmDelete && <button type="button" className="db-btn db-btn-ghost" style={{ height: 44 }} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</button>}
          {edit && confirmDelete && <button type="button" className="db-btn db-btn-danger" style={{ height: 44 }} onClick={() => { deleteIssue(edit.id); toast('Issue deleted'); onClose() }}>Yes, delete it</button>}
        </div>
      </form>
    </Modal>
  )
}
