'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Check, Cloud, CloudOff, KeyRound, LogIn, LogOut, RefreshCw, UploadCloud } from 'lucide-react'
import { createBooks, reconcile, setPassword, signOut, useCloudStatus } from '../_lib/cloud'
import { readLocalBooks } from '../_lib/store'

export function AccountCard() {
  const cloud = useCloudStatus()
  const [busy, setBusy] = useState(false)
  const local = cloud.state === 'no-books' ? readLocalBooks() : null
  const localCount = local ? local.properties.length + local.tenants.length + local.transactions.length : 0

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn() } finally { setBusy(false) } }

  return (
    <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {cloud.state === 'synced' || cloud.state === 'saving' ? <Cloud className="db-brandc" size={20} /> : <CloudOff size={20} className="db-faint" />}
        <h2 className="db-h2">Account &amp; sync</h2>
      </div>

      {cloud.state === 'off' && (
        <div className="db-sub">Accounts aren&rsquo;t switched on for this site yet. Everything is saved in this browser.</div>
      )}
      {cloud.state === 'checking' && <div className="db-skel" style={{ height: 40 }} />}
      {cloud.state === 'signed-out' && (
        <>
          <div className="db-sub">Sign in to keep your books in your account: the same data on your phone and laptop, and a portal where tenants can see their lease and send repair requests.</div>
          <Link href="/propman/login" className="db-btn db-btn-primary" style={{ justifySelf: 'start' }}><LogIn /> Sign in</Link>
        </>
      )}
      {cloud.state === 'no-books' && (
        <>
          <div className="db-sub">Signed in as <b style={{ color: 'var(--db-text)' }}>{cloud.email}</b>. Your account doesn&rsquo;t have any books yet.</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {localCount > 0 && <button type="button" className="db-btn db-btn-primary" disabled={busy} onClick={() => run(() => createBooks(local))}><UploadCloud /> Move this device&rsquo;s books to my account</button>}
            <button type="button" className={'db-btn' + (localCount > 0 ? '' : ' db-btn-primary')} disabled={busy} onClick={() => run(() => createBooks(null))}>Start fresh books</button>
            <button type="button" className="db-btn db-btn-ghost" disabled={busy} onClick={() => run(signOut)}><LogOut /> Sign out</button>
          </div>
          {localCount > 0 && <div className="db-help">Moving copies {local!.properties.length} properties, {local!.tenants.length} tenants and {local!.transactions.length} transactions up. The copy in this browser stays as a backup.</div>}
        </>
      )}
      {(cloud.state === 'synced' || cloud.state === 'saving' || cloud.state === 'error') && (
        <>
          <div className="db-sub">
            Signed in as <b style={{ color: 'var(--db-text)' }}>{cloud.email}</b> &middot;{' '}
            {cloud.state === 'saving' ? 'Saving…' : cloud.state === 'synced' ? 'All changes saved' : <span className="db-expense">Some changes didn&rsquo;t save</span>}
          </div>
          {cloud.state === 'error' && <div className="db-error" role="alert">{cloud.error}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {cloud.state === 'error' && <button type="button" className="db-btn db-btn-primary" disabled={busy} onClick={() => run(reconcile)}><RefreshCw /> Try again</button>}
            <button type="button" className="db-btn db-btn-ghost" disabled={busy} onClick={() => run(signOut)}><LogOut /> Sign out</button>
          </div>
          <PasswordForm />
          <div className="db-help">Tenants sign in at <b>{typeof window !== 'undefined' ? window.location.host : ''}/propman/portal</b> with the email on their tenant record.</div>
        </>
      )}
      {cloud.state === 'tenant' && (
        <div className="db-sub">You&rsquo;re signed in as a tenant. <Link href="/propman/portal" style={{ color: 'var(--db-brand)' }}>Open your portal</Link></div>
      )}
    </div>
  )
}

/** Set or change the landlord's password, so they can sign in on any device without an emailed link. */
function PasswordForm() {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [done, setDone] = useState(false)

  if (!open) {
    return (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="db-btn db-btn-sm" onClick={() => { setOpen(true); setDone(false) }}><KeyRound /> Set a password</button>
        {done && <span className="db-help" style={{ color: 'var(--db-income)' }}><Check size={13} style={{ verticalAlign: -2 }} /> Password saved. Sign in with it on any device.</span>}
      </div>
    )
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (pw.length < 8) { setMsg('Use at least 8 characters.'); return }
    setBusy(true)
    const err = await setPassword(pw)
    setBusy(false)
    if (err) { setMsg(err); return }
    setPw(''); setMsg(''); setOpen(false); setDone(true)
  }
  return (
    <form className="db-form" onSubmit={save} style={{ gap: 8 }}>
      <label className="db-label" htmlFor="acct-pw">New password</label>
      <input id="acct-pw" className="db-input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} style={{ maxWidth: 320 }} data-autofocus />
      {msg && <div className="db-error" role="alert">{msg}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" className="db-btn db-btn-primary db-btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => { setOpen(false); setPw(''); setMsg('') }}>Cancel</button>
      </div>
    </form>
  )
}
