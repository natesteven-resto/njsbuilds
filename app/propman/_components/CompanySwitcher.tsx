'use client'

// Company switcher (like QuickBooks): one account, several companies, each with completely separate books.

import { useState } from 'react'
import { Building, Check, ChevronsUpDown, Plus } from 'lucide-react'
import { addCompany, switchCompany, useCloudStatus } from '../_lib/cloud'
import { useDB } from '../_lib/store'
import { Modal } from './Modal'

/** The company name, as a button that opens the switcher when signed in. */
export function CompanyButton({ compact }: { compact?: boolean }) {
  const db = useDB()
  const cloud = useCloudStatus()
  const [open, setOpen] = useState(false)
  const name = db.settings.businessName
  if (!cloud.bookId) {
    return compact
      ? <span className="db-sub db-company-compact">{name}</span>
      : null
  }
  return (
    <>
      <button type="button" className={'db-company' + (compact ? ' db-company-compact' : '')} onClick={() => setOpen(true)} title="Switch company">
        {!compact && <Building />}
        <span className="db-company-name">{name}</span>
        <ChevronsUpDown />
      </button>
      {open && <CompanySheet onClose={() => setOpen(false)} />}
    </>
  )
}

function CompanySheet({ onClose }: { onClose: () => void }) {
  const db = useDB()
  const cloud = useCloudStatus()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const companies = (cloud.companies ?? []).map((c) => (c.id === cloud.bookId ? { ...c, name: db.settings.businessName } : c))

  const pick = async (id: string) => {
    if (id === cloud.bookId) { onClose(); return }
    setBusy(true)
    await switchCompany(id)
  }
  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const err = await addCompany(name)
    if (err) { setError(err); setBusy(false) }
  }

  return (
    <Modal title="Your companies" onClose={onClose}>
      <p className="db-sub" style={{ margin: '0 0 12px' }}>Each company keeps its own properties, tenants and money. Nothing is shared between them.</p>
      <div className="db-quick">
        {companies.map((c) => (
          <button key={c.id} type="button" className="db-quick-item" disabled={busy} onClick={() => void pick(c.id)} aria-current={c.id === cloud.bookId ? 'true' : undefined}>
            <span className="db-quick-icon"><Building /></span>
            <span style={{ flex: 1 }}><b>{c.name}</b><span>{c.role === 'owner' ? '' : c.role === 'editor' ? 'Shared with you · ' : 'Shared with you · view only · '}{c.id === cloud.bookId ? 'Open now' : 'Tap to open'}</span></span>
            {c.id === cloud.bookId && <Check style={{ color: 'var(--db-brand)' }} />}
          </button>
        ))}
        {!adding ? (
          <button type="button" className="db-quick-item" disabled={busy} onClick={() => setAdding(true)}>
            <span className="db-quick-icon"><Plus /></span>
            <span><b>Add a company</b><span>For rentals you own a different way, like with a partner</span></span>
          </button>
        ) : (
          <form onSubmit={create} className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
            <div className="db-field">
              <label className="db-label" htmlFor="co-name">Company name</label>
              <input id="co-name" className="db-input" data-autofocus autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Smith & Jones Rentals LLC" maxLength={120} />
            </div>
            {error && <div style={{ color: 'var(--db-expense)', fontSize: 14 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="db-btn db-btn-ghost" onClick={() => { setAdding(false); setError(null) }} disabled={busy}>Cancel</button>
              <button type="submit" className="db-btn db-btn-primary" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create and open'}</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
