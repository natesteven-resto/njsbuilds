'use client'

import { useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { addVendor, deleteVendor, restoreVendor, updateVendor, useDB } from '../_lib/store'
import { VENDOR_TRADES, type Vendor } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'
import { phoneInput } from '../_lib/format'

export type VendorPrefill = Partial<Omit<Vendor, 'id' | 'createdAt'>>

export function VendorForm({ edit, prefill, onClose, onSaved, onDeleted }: { edit?: Vendor; prefill?: VendorPrefill; onClose: () => void; onSaved?: (v: Vendor) => void; onDeleted?: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const src = edit ?? prefill ?? {}
  const [name, setName] = useState(src.name ?? '')
  const [trade, setTrade] = useState<Vendor['trade']>(src.trade ?? 'handyman')
  const [phone, setPhone] = useState(src.phone ?? '')
  const [email, setEmail] = useState(src.email ?? '')
  const [notes, setNotes] = useState(src.notes ?? '')
  const [aka, setAka] = useState((src.aka ?? []).join(', '))
  const [w9, setW9] = useState(!!src.w9)
  const [no1099, setNo1099] = useState(!!src.no1099)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) { setError('Give them a name.'); return }
    const clash = db.vendors.find((v) => v.id !== edit?.id && v.name.trim().toLowerCase() === n.toLowerCase())
    if (clash) { setError(clash.name + ' is already in your vendors.'); return }
    const others = aka.split(',').map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== n.toLowerCase())
    // Renamed: keep the old name so past payments still match.
    if (edit && edit.name.trim().toLowerCase() !== n.toLowerCase() && !others.some((o) => o.toLowerCase() === edit.name.trim().toLowerCase())) others.push(edit.name.trim())
    const payload = { name: n, trade, phone: phone.trim(), email: email.trim(), notes: notes.trim(), aka: others.length ? others : undefined, w9: w9 || undefined, no1099: no1099 || undefined }
    if (edit) {
      updateVendor(edit.id, payload)
      onSaved?.({ ...edit, ...payload })
      toast('Saved')
    } else {
      const v = addVendor(payload)
      onSaved?.(v)
      toast('Added ' + v.name)
    }
    onClose()
  }

  const doDelete = () => {
    if (!edit) return
    const removed = deleteVendor(edit.id)
    onClose()
    onDeleted?.()
    if (removed) toast('Removed ' + removed.name + ' (their payments stay in your books)', { label: 'Undo', onClick: () => restoreVendor(removed) })
  }

  return (
    <Modal title={edit ? 'Edit vendor' : 'Add a vendor'} onClose={onClose}>
      <form className="db-form" onSubmit={submit}>
        <div className="db-field">
          <label className="db-label" htmlFor="v-name">Name</label>
          <input id="v-name" data-autofocus className="db-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ace Plumbing" autoComplete="off" />
          <div className="db-help">Use the name you put on payments, so they line up.</div>
        </div>
        <div className="db-field">
          <span className="db-label">What they do</span>
          <div className="db-chips" role="group" aria-label="What they do">
            {VENDOR_TRADES.map((t) => <button key={t.id} type="button" className="db-chip db-chip-sm" aria-pressed={trade === t.id} onClick={() => setTrade(t.id)}>{t.label}</button>)}
          </div>
        </div>
        <div className="db-grid2 db-stack">
          <div className="db-field">
            <label className="db-label" htmlFor="v-phone">Phone</label>
            <input id="v-phone" className="db-input" type="tel" value={phone} onChange={(e) => setPhone(phoneInput(phone, e.target.value))} placeholder="(316) 555-0100" autoComplete="off" />
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor="v-email">Email</label>
            <input id="v-email" className="db-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="v-aka">Also shows up as <span className="db-faint" style={{ fontWeight: 500 }}>(optional)</span></label>
          <input id="v-aka" className="db-input" value={aka} onChange={(e) => setAka(e.target.value)} placeholder="ACE PLUMBING LLC, Dale's Plumbing" autoComplete="off" />
          <div className="db-help">Other names on your bank statement or old payments, separated by commas.</div>
        </div>
        <div className="db-field">
          <label className="db-label" htmlFor="v-notes">Notes</label>
          <textarea id="v-notes" className="db-input" rows={2} style={{ height: 'auto', paddingTop: 10 }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ask for Dale. Has the lockbox code." />
        </div>
        <div className="db-field" style={{ gap: 8 }}>
          <span className="db-label">Tax forms</span>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={w9} onChange={(e) => setW9(e.target.checked)} style={{ marginTop: 3 }} />
            <span>I have their W-9 <span className="db-faint">(their name, address and tax ID, for the 1099)</span></span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={no1099} onChange={(e) => setNo1099(e.target.checked)} style={{ marginTop: 3 }} />
            <span>Doesn’t get a 1099 <span className="db-faint">(a corporation, or a store)</span></span>
          </label>
        </div>

        {error && <div className="db-error" role="alert">{error}</div>}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="db-btn db-btn-primary" style={{ flex: '1 1 160px', height: 44 }}><Check /> {edit ? 'Save changes' : 'Add vendor'}</button>
          {edit && !confirmDelete && <button type="button" className="db-btn db-btn-ghost" style={{ height: 44 }} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</button>}
          {edit && confirmDelete && <button type="button" className="db-btn db-btn-danger" style={{ height: 44 }} onClick={doDelete}>Yes, delete</button>}
        </div>
      </form>
    </Modal>
  )
}
