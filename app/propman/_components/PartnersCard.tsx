'use client'

// Settings → People: share this company with a partner (owner), or leave a shared one (partner).

import { useCallback, useEffect, useState } from 'react'
import { LogOut, Mail, Trash2, UserPlus, Users } from 'lucide-react'
import { inviteMember, leaveCompany, listMembers, removeMember, resendInvite, setMemberRole, useCloudStatus, type Member } from '../_lib/cloud'
import { useDB } from '../_lib/store'
import { useUI } from './ui'

const ROLE_LABEL: Record<Member['role'], string> = { editor: 'Can make changes', viewer: 'View only' }

export function PartnersCard() {
  const cloud = useCloudStatus()
  const db = useDB()
  if (!cloud.bookId || !cloud.role) return null
  return (
    <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <Users size={20} className="db-brandc" />
        <h2 className="db-h2">People</h2>
      </div>
      {cloud.role === 'owner' ? <OwnerView name={db.settings.businessName} /> : <PartnerView role={cloud.role} name={db.settings.businessName} />}
    </div>
  )
}

function OwnerView({ name }: { name: string }) {
  const { toast } = useUI()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Member['role']>('editor')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)

  const load = useCallback(() => { void listMembers().then(setMembers) }, [])
  useEffect(load, [load])

  const invite = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const err = await inviteMember(email, role)
    setBusy(false)
    if (err) { setError(err); return }
    toast('Shared with ' + email.trim().toLowerCase() + '. We emailed them a sign-in link.')
    setEmail('')
    load()
  }
  const run = async (fn: () => Promise<string | null>, done?: string) => {
    setBusy(true)
    const err = await fn()
    setBusy(false)
    if (err) toast(err); else if (done) toast(done)
    setConfirm(null)
    load()
  }

  return (
    <>
      <div className="db-sub">Share <b style={{ color: 'var(--db-text)' }}>{name}</b> with a partner. They sign in with their own email and see only this company, not your others.</div>

      {members === null ? <div className="db-skel" style={{ height: 40 }} /> : members.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          {members.map((m) => (
            <div key={m.id} className="db-row" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '10px 12px', border: '1px solid var(--db-line)', borderRadius: 10 }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <b style={{ display: 'block', overflowWrap: 'anywhere' }}>{m.email}</b>
                <span className="db-help">{m.joined ? 'Signed in' : 'Invited, hasn’t signed in yet'}</span>
              </div>
              <select className="db-input" style={{ width: 'auto', height: 34 }} value={m.role} disabled={busy} aria-label={'What ' + m.email + ' can do'}
                onChange={(e) => void run(() => setMemberRole(m.id, e.target.value as Member['role']), 'Updated')}>
                <option value="editor">{ROLE_LABEL.editor}</option>
                <option value="viewer">{ROLE_LABEL.viewer}</option>
              </select>
              {!m.joined && <button type="button" className="db-btn db-btn-sm db-btn-ghost" disabled={busy} onClick={() => void run(() => resendInvite(m.email), 'Sent the link again')}><Mail /> Resend</button>}
              {confirm === m.id
                ? <button type="button" className="db-btn db-btn-sm db-btn-danger" disabled={busy} onClick={() => void run(() => removeMember(m.id), 'Removed ' + m.email)}>Remove access</button>
                : <button type="button" className="db-btn db-btn-sm db-btn-ghost db-btn-icon" disabled={busy} onClick={() => setConfirm(m.id)} aria-label={'Remove ' + m.email}><Trash2 /></button>}
            </div>
          ))}
        </div>
      )}

      <form onSubmit={invite} style={{ display: 'grid', gap: 8 }}>
        <label className="db-label" htmlFor="pt-email">Partner&rsquo;s email</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input id="pt-email" className="db-input" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="partner@example.com" style={{ flex: '1 1 220px' }} />
          <select className="db-input" style={{ width: 'auto' }} value={role} onChange={(e) => setRole(e.target.value as Member['role'])} aria-label="What they can do">
            <option value="editor">{ROLE_LABEL.editor}</option>
            <option value="viewer">{ROLE_LABEL.viewer}</option>
          </select>
          <button type="submit" className="db-btn db-btn-primary" disabled={busy || !email.trim()}><UserPlus /> Share</button>
        </div>
        {error && <div className="db-error" role="alert">{error}</div>}
        <div className="db-help">&ldquo;Can make changes&rdquo; lets them add rent, expenses, tenants and repairs. Only you can add or remove people. They&rsquo;ll get an email with a sign-in link, or they can sign in at <b>{typeof window !== 'undefined' ? window.location.host : ''}/propman/login</b> with this email.</div>
      </form>
    </>
  )
}

function PartnerView({ role, name }: { role: 'editor' | 'viewer'; name: string }) {
  const { toast } = useUI()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const leave = async () => {
    setBusy(true)
    const err = await leaveCompany()
    if (err) { toast(err); setBusy(false) }
  }
  return (
    <>
      <div className="db-sub"><b style={{ color: 'var(--db-text)' }}>{name}</b> is shared with you &middot; {role === 'editor' ? 'you can make changes' : 'view only'}. The owner decides who has access.</div>
      <div>
        {confirm
          ? <button type="button" className="db-btn db-btn-danger db-btn-sm" disabled={busy} onClick={() => void leave()}><LogOut /> Yes, stop seeing this company</button>
          : <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => setConfirm(true)}><LogOut /> Leave this company</button>}
      </div>
    </>
  )
}
