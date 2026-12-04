'use client'

import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { centsToInput, parseMoney } from '../_lib/money'
import { currentTenant } from '../_lib/reports'
import { addTenant, deleteTenant, updateProperty, updateTenant, useDB } from '../_lib/store'
import type { Tenant } from '../_lib/types'
import { Modal } from './Modal'
import { useUI, type TenantPrefill } from './ui'
import { phoneInput } from '../_lib/format'

interface Draft {
  name: string; email: string; phone: string; propertyId: string; unitId: string
  rent: string; leaseStart: string; leaseEnd: string; dueDay: string; deposit: string; moveOut: string; notes: string
}

export function TenantForm({ edit, prefill, onClose }: { edit?: Tenant; prefill?: TenantPrefill; onClose: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const properties = useMemo(() => db.properties.filter((p) => !p.archived), [db.properties])

  const [d, setD] = useState<Draft>(() => {
    const src = edit ?? prefill ?? {}
    const propertyId = src.propertyId ?? properties[0]?.id ?? ''
    const prop = properties.find((p) => p.id === propertyId)
    // Default to the first vacant unit.
    const unitId = src.unitId ?? prop?.units.find((u) => !currentTenant(db.tenants, u.id))?.id ?? prop?.units[0]?.id ?? ''
    const unit = prop?.units.find((u) => u.id === unitId)
    return {
      name: src.name ?? '', email: src.email ?? '', phone: src.phone ?? '', propertyId, unitId,
      rent: unit?.rent ? centsToInput(unit.rent) : '',
      leaseStart: src.leaseStart ?? '', leaseEnd: src.leaseEnd ?? '', dueDay: String(src.dueDay ?? 1),
      deposit: src.deposit ? centsToInput(src.deposit) : '', moveOut: src.moveOut ?? '', notes: src.notes ?? '',
    }
  })
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const property = properties.find((p) => p.id === d.propertyId)

  const pickUnit = (propertyId: string, unitId: string) => {
    const u = properties.find((p) => p.id === propertyId)?.units.find((x) => x.id === unitId)
    patch({ propertyId, unitId, rent: u?.rent ? centsToInput(u.rent) : d.rent })
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!d.name.trim()) { setError('Enter the tenant’s name.'); return }
    if (!d.propertyId || !d.unitId) { setError('Pick the property and unit they rent.'); return }
    const due = parseInt(d.dueDay, 10)
    const payload = {
      name: d.name.trim(), email: d.email.trim(), phone: d.phone.trim(), propertyId: d.propertyId, unitId: d.unitId,
      leaseStart: d.leaseStart || undefined, leaseEnd: d.leaseEnd || undefined,
      dueDay: Number.isFinite(due) ? Math.min(Math.max(due, 1), 28) : 1,
      deposit: parseMoney(d.deposit) || undefined, moveOut: d.moveOut || undefined, notes: d.notes.trim(),
    }
    // Rent lives on the unit (one lease per door), so keep it in sync from here.
    const rent = parseMoney(d.rent)
    if (rent !== null && property) {
      const unit = property.units.find((u) => u.id === d.unitId)
      if (unit && unit.rent !== rent) updateProperty(property.id, { units: property.units.map((u) => (u.id === d.unitId ? { ...u, rent } : u)) })
    }
    if (edit) {
      updateTenant(edit.id, payload)
      toast('Tenant updated')
    } else {
      addTenant(payload)
      toast('Added ' + payload.name)
    }
    onClose()
  }

  const remove = () => {
    if (!edit) return
    deleteTenant(edit.id)
    toast('Deleted ' + edit.name)
    onClose()
  }

  return (
    <Modal title={edit ? 'Edit tenant' : 'Add tenant'} onClose={onClose}>
      <form className="db-form" onSubmit={submit}>
        <div className="db-field">
          <label className="db-label" htmlFor="t-name">Name</label>
          <input id="t-name" data-autofocus className="db-input" value={d.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Jordan Smith" autoComplete="off" />
        </div>
        <div className="db-grid2 db-stack">
          <div className="db-field"><label className="db-label" htmlFor="t-phone">Phone</label><input id="t-phone" className="db-input" type="tel" value={d.phone} onChange={(e) => patch({ phone: phoneInput(d.phone, e.target.value) })} placeholder="(316) 555-0100" autoComplete="off" /></div>
          <div className="db-field"><label className="db-label" htmlFor="t-email">Email</label><input id="t-email" className="db-input" type="email" value={d.email} onChange={(e) => patch({ email: e.target.value })} autoComplete="off" /></div>
        </div>

        <div className="db-field">
          <span className="db-label">Renting</span>
          <div className="db-chips">
            {properties.map((p) => (
              <button key={p.id} type="button" className="db-chip" aria-pressed={d.propertyId === p.id} onClick={() => pickUnit(p.id, p.units.find((u) => !currentTenant(db.tenants, u.id))?.id ?? p.units[0]?.id ?? '')}>
                <span className="db-dot" style={{ background: p.color }} />{p.name}
              </button>
            ))}
          </div>
          {property && property.units.length > 1 && (
            <div className="db-chips" style={{ marginTop: 8 }}>
              {property.units.map((u) => {
                const occ = currentTenant(db.tenants, u.id)
                return (
                  <button key={u.id} type="button" className="db-chip db-chip-sm" aria-pressed={d.unitId === u.id} onClick={() => pickUnit(property.id, u.id)}>
                    {u.label}{occ && occ.id !== edit?.id ? <span className="db-faint" style={{ fontSize: 11 }}>{occ.name.split(' ')[0]}</span> : <span className="db-faint" style={{ fontSize: 11 }}>{occ ? '' : 'vacant'}</span>}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="db-grid2">
          <div className="db-field"><label className="db-label" htmlFor="t-rent">Rent / month</label><input id="t-rent" className="db-input db-num" inputMode="decimal" value={d.rent} onChange={(e) => patch({ rent: e.target.value })} placeholder="1,200" /></div>
          <div className="db-field"><label className="db-label" htmlFor="t-due">Due on day</label><input id="t-due" className="db-input db-num" inputMode="numeric" value={d.dueDay} onChange={(e) => patch({ dueDay: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></div>
        </div>
        <div className="db-grid2">
          <div className="db-field"><label className="db-label" htmlFor="t-ls">Lease start</label><input id="t-ls" type="date" className="db-input db-num" value={d.leaseStart} onChange={(e) => patch({ leaseStart: e.target.value })} /></div>
          <div className="db-field"><label className="db-label" htmlFor="t-le">Lease end <span className="db-faint" style={{ fontWeight: 500 }}>(blank = month-to-month)</span></label><input id="t-le" type="date" className="db-input db-num" value={d.leaseEnd} onChange={(e) => patch({ leaseEnd: e.target.value })} /></div>
        </div>
        <div className="db-grid2">
          <div className="db-field"><label className="db-label" htmlFor="t-dep">Deposit held</label><input id="t-dep" className="db-input db-num" inputMode="decimal" value={d.deposit} onChange={(e) => patch({ deposit: e.target.value })} placeholder="0" /></div>
          {edit ? (
            <div className="db-field"><label className="db-label" htmlFor="t-mo">Moved out</label><input id="t-mo" type="date" className="db-input db-num" value={d.moveOut} onChange={(e) => patch({ moveOut: e.target.value })} /></div>
          ) : <div />}
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="t-notes">Notes</label>
          <textarea id="t-notes" className="db-input db-textarea" rows={3} value={d.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Pets, vehicles, emergency contact, how they like to be reached…" />
        </div>

        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: '1 1 160px', height: 44 }}><Check /> {edit ? 'Save changes' : 'Add tenant'}</button>
          <button type="button" className="db-btn" style={{ height: 44 }} onClick={onClose}>Cancel</button>
          {edit && !confirmDelete && <button type="button" className="db-btn db-btn-ghost" style={{ height: 44 }} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</button>}
          {edit && confirmDelete && <button type="button" className="db-btn db-btn-danger" style={{ height: 44 }} onClick={remove}>Yes, delete record</button>}
        </div>
        {edit && <div className="db-help">Moving out? Set the move-out date instead of deleting, so their history stays.</div>}
      </form>
    </Modal>
  )
}
