'use client'

import { useState } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { centsToInput, parseMoney } from '../_lib/money'
import { addProperty, uid, updateProperty, useDB } from '../_lib/store'
import { PROPERTY_COLORS, PROPERTY_TYPES, type Property, type PropertyType, type Unit } from '../_lib/types'
import { Modal } from './Modal'
import { formatZip, US_STATES } from '../_lib/format'
import { isManagerAccount } from '../_lib/vendors'

interface UnitDraft { id: string; label: string; rent: string }

interface Draft {
  name: string; address: string; city: string; state: string; zip: string; type: PropertyType; color: string
  purchasePrice: string; purchaseDate: string; units: UnitDraft[]
  managed: boolean; managedBy: string
}

function fromProperty(p?: Property, nextColor?: string): Draft {
  return {
    name: p?.name ?? '', address: p?.address ?? '', city: p?.city ?? '', state: p?.state ?? '', zip: p?.zip ?? '',
    type: p?.type ?? 'single', color: p?.color ?? nextColor ?? PROPERTY_COLORS[0],
    purchasePrice: p?.purchasePrice ? centsToInput(p.purchasePrice) : '', purchaseDate: p?.purchaseDate ?? '',
    managed: !!p?.managedBy?.trim(), managedBy: p?.managedBy ?? '',
    units: (p?.units ?? [{ id: uid(), label: 'Main', rent: 0 }]).map((u) => ({ id: u.id, label: u.label, rent: u.rent ? centsToInput(u.rent) : '' })),
  }
}

/** Details to start a new property from, e.g. an address read off a manager's report. */
export interface PropertyPrefill { name?: string; address?: string; city?: string; state?: string; zip?: string; units?: string[]; managedBy?: string }

function fromPrefill(f: PropertyPrefill, color: string): Draft {
  const base = fromProperty(undefined, color)
  const units = (f.units ?? []).map((u) => u.trim()).filter(Boolean)
  const st = (f.state ?? '').trim().toUpperCase()
  return {
    ...base,
    name: f.name?.trim() || f.address?.trim() || '', address: f.address?.trim() ?? '', city: f.city?.trim() ?? '',
    state: US_STATES.some((x) => x.code === st) ? st : '', zip: formatZip(f.zip ?? ''),
    type: units.length > 1 ? 'multi' : 'single',
    managed: !!f.managedBy?.trim(), managedBy: f.managedBy?.trim() ?? '',
    units: units.length ? units.map((label) => ({ id: uid(), label, rent: '' })) : base.units,
  }
}

export function PropertyForm({ edit, prefill, onClose, onSaved }: { edit?: Property; prefill?: PropertyPrefill; onClose: () => void; onSaved?: (p: Property) => void }) {
  const db = useDB()
  const [d, setD] = useState<Draft>(() => {
    const color = PROPERTY_COLORS[db.properties.length % PROPERTY_COLORS.length]
    return !edit && prefill ? fromPrefill(prefill, color) : fromProperty(edit, color)
  })
  const [error, setError] = useState('')
  // Companies already in the books (manager report accounts and other properties), to pick from.
  const knownManagers = [...new Set([
    ...db.properties.map((p) => p.managedBy?.trim() ?? ''),
    ...db.transactions.filter((t) => isManagerAccount(t.account)).map((t) => t.account.trim().replace(/^managed by /i, '')),
  ].filter((x) => x && x.toLowerCase() !== 'property manager'))].sort()
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const patchUnit = (id: string, p: Partial<UnitDraft>) => setD((x) => ({ ...x, units: x.units.map((u) => (u.id === id ? { ...u, ...p } : u)) }))

  const addUnit = () => setD((x) => ({ ...x, units: [...x.units, { id: uid(), label: 'Unit ' + String.fromCharCode(65 + x.units.length), rent: '' }] }))
  const removeUnit = (id: string) => setD((x) => ({ ...x, units: x.units.filter((u) => u.id !== id) }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!d.name.trim()) { setError('Give the property a name.'); return }
    if (d.units.length === 0) { setError('Add at least one unit.'); return }
    if (d.managed && !d.managedBy.trim()) { setError('Name the management company, or switch back to “I do”.'); return }
    const units: Unit[] = d.units.map((u) => ({ id: u.id, label: u.label.trim() || 'Unit', rent: parseMoney(u.rent) ?? 0 }))
    const price = parseMoney(d.purchasePrice)
    const payload = {
      name: d.name.trim(), address: d.address.trim(), city: d.city.trim(), state: d.state.trim().toUpperCase(), zip: d.zip.trim(),
      type: d.type, color: d.color, units, purchasePrice: price && price > 0 ? price : undefined, purchaseDate: d.purchaseDate || undefined,
      managedBy: d.managed ? d.managedBy.trim() : undefined,
    }
    if (edit) {
      updateProperty(edit.id, payload)
      onSaved?.({ ...edit, ...payload })
    } else {
      const p = addProperty(payload)
      onSaved?.(p)
    }
    onClose()
  }

  return (
    <Modal title={edit ? 'Edit property' : 'Add property'} onClose={onClose} wide>
      <form className="db-form" onSubmit={submit}>
        <div className="db-field">
          <label className="db-label" htmlFor="p-name">Name</label>
          <input id="p-name" data-autofocus className="db-input" value={d.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Maple St Duplex" autoComplete="off" />
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="p-address">Street address</label>
          <input id="p-address" className="db-input" value={d.address} onChange={(e) => patch({ address: e.target.value })} placeholder="412 Maple St" autoComplete="off" />
        </div>
        <div className="db-grid2" style={{ gridTemplateColumns: '2fr 1.5fr 1fr' }}>
          <div className="db-field"><label className="db-label" htmlFor="p-city">City</label><input id="p-city" className="db-input" value={d.city} onChange={(e) => patch({ city: e.target.value })} /></div>
          <div className="db-field"><label className="db-label" htmlFor="p-state">State</label><select id="p-state" className="db-select" value={d.state.trim().toUpperCase()} onChange={(e) => patch({ state: e.target.value })}>
            <option value="">Pick…</option>
            {d.state.trim() && !US_STATES.some((st) => st.code === d.state.trim().toUpperCase()) && <option value={d.state.trim().toUpperCase()}>{d.state}</option>}
            {US_STATES.map((st) => <option key={st.code} value={st.code}>{st.name}</option>)}
          </select></div>
          <div className="db-field"><label className="db-label" htmlFor="p-zip">ZIP</label><input id="p-zip" className="db-input db-num" inputMode="numeric" value={d.zip} onChange={(e) => patch({ zip: formatZip(e.target.value) })} autoComplete="off" /></div>
        </div>
        <div className="db-grid2">
          <div className="db-field">
            <label className="db-label" htmlFor="p-type">Type</label>
            <select id="p-type" className="db-select" value={d.type} onChange={(e) => patch({ type: e.target.value as PropertyType })}>
              {PROPERTY_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div className="db-field">
            <span className="db-label">Color</span>
            <div className="db-chips" style={{ gap: 6 }}>
              {PROPERTY_COLORS.map((c) => (
                <button key={c} type="button" aria-label={'Color ' + c} aria-pressed={d.color === c} onClick={() => patch({ color: c })}
                  style={{ width: 26, height: 26, borderRadius: 8, background: c, border: d.color === c ? '3px solid #fff' : '3px solid transparent', cursor: 'pointer', padding: 0 }} />
              ))}
            </div>
          </div>
        </div>
        <div className="db-grid2">
          <div className="db-field">
            <label className="db-label" htmlFor="p-price">Purchase price <span className="db-faint" style={{ fontWeight: 500 }}>(optional)</span></label>
            <input id="p-price" className="db-input db-num" inputMode="decimal" value={d.purchasePrice} onChange={(e) => patch({ purchasePrice: e.target.value })} placeholder="185,000" />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="p-date">Purchase date</label>
            <input id="p-date" type="date" className="db-input db-num" value={d.purchaseDate} onChange={(e) => patch({ purchaseDate: e.target.value })} />
          </div>
        </div>

        <div className="db-field">
          <span className="db-label">Who finds tenants and collects rent?</span>
          <div className="db-seg" role="group" aria-label="Who runs it" style={{ justifySelf: 'start' }}>
            <button type="button" aria-pressed={!d.managed} onClick={() => patch({ managed: false })}>I do</button>
            <button type="button" aria-pressed={d.managed} onClick={() => patch({ managed: true })}>A management company</button>
          </div>
          {d.managed && (
            <>
              <input id="p-manager" className="db-input" style={{ marginTop: 8 }} value={d.managedBy} onChange={(e) => patch({ managedBy: e.target.value })}
                placeholder="Company name" aria-label="Management company" list="p-managers" autoComplete="off" />
              {knownManagers.length > 0 && <datalist id="p-managers">{knownManagers.map((m) => <option key={m} value={m} />)}</datalist>}
              <div className="db-help" style={{ marginTop: 6 }}>PropMan won&rsquo;t ask you to find tenants, chase rent or renew leases here. Their monthly statement goes in through Import.</div>
            </>
          )}
        </div>

        <div className="db-field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="db-label" style={{ margin: 0 }}>Units &amp; rent</span>
            <button type="button" className="db-btn db-btn-sm" onClick={addUnit}><Plus /> Add unit</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {d.units.map((u) => (
              <div key={u.id} className="db-card" style={{ padding: 10, display: 'grid', gridTemplateColumns: 'minmax(90px, 2fr) minmax(90px, 1fr) auto', gap: 8, alignItems: 'end', background: 'var(--db-bg2)' }}>
                <div className="db-field"><span className="db-label" style={{ fontSize: 11 }}>Unit</span><input className="db-input" style={{ height: 38 }} value={u.label} onChange={(e) => patchUnit(u.id, { label: e.target.value })} aria-label="Unit label" /></div>
                <div className="db-field"><span className="db-label" style={{ fontSize: 11 }}>Rent / mo</span><input className="db-input db-num" style={{ height: 38 }} inputMode="decimal" value={u.rent} onChange={(e) => patchUnit(u.id, { rent: e.target.value })} placeholder="1,200" aria-label="Monthly rent" /></div>
                <button type="button" className="db-btn db-btn-ghost db-btn-icon" style={{ height: 38 }} onClick={() => removeUnit(u.id)} aria-label="Remove unit" disabled={d.units.length === 1}><Trash2 /></button>
              </div>
            ))}
          </div>
          <div className="db-help" style={{ marginTop: 6 }}>{d.managed ? 'Tenants are optional on a managed property.' : 'Add tenants from the property page once it’s saved.'}</div>
        </div>

        {error && <div className="db-error" role="alert">{error}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: 1, height: 44 }}><Check /> {edit ? 'Save changes' : 'Add property'}</button>
          <button type="button" className="db-btn" style={{ height: 44 }} onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  )
}
