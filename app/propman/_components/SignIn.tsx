'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowLeft, DoorOpen, Mail } from 'lucide-react'
import { cloudConfigured, getSupabase, sendMagicLink, signInWithPassword } from '../_lib/cloud'

const ERRORS: Record<string, string> = {
  'link-expired': 'That sign-in link expired or was already used. Send a new one and tap the newest email.',
  'missing-code': 'That sign-in link was incomplete. Send a new one.',
  'not-configured': 'Accounts aren’t set up yet.',
}

/** Landlords sign in with email + password (or an emailed link as a fallback); tenants by emailed link. */
export function SignIn({ who, error }: { who: 'landlord' | 'tenant'; error?: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [useLink, setUseLink] = useState(who === 'tenant')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(error ? ERRORS[error] ?? '' : '')
  const configured = cloudConfigured()

  // Already signed in on this device: skip the form.
  useEffect(() => {
    void getSupabase()?.auth.getSession().then(({ data }) => {
      if (data.session) window.location.replace(who === 'tenant' ? '/propman/portal' : '/propman')
    })
  }, [who])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setMsg('Enter a valid email address.'); return }
    setBusy(true)
    setMsg('')
    if (!useLink) {
      if (!password) { setBusy(false); setMsg('Enter your password.'); return }
      const err = await signInWithPassword(email, password)
      if (err) { setBusy(false); setMsg(err) } else window.location.replace('/propman')
      return
    }
    const err = await sendMagicLink(email, who === 'tenant' ? '/propman/portal' : '/propman/settings?welcome=1')
    setBusy(false)
    if (err) setMsg(err)
    else setSent(true)
  }

  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div className="db-card db-card-pad" style={{ width: '100%', maxWidth: 400, display: 'grid', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="db-brand-mark"><DoorOpen size={20} /></span>
          <div>
            <div className="db-brand-name db-display">PropMan</div>
            <div className="db-sub" style={{ fontSize: 12.5 }}>{who === 'tenant' ? 'Tenant portal' : 'Landlord sign-in'}</div>
          </div>
        </div>
        {!configured ? (
          <div className="db-muted">Accounts aren&rsquo;t switched on yet. {who === 'landlord' ? 'PropMan still works on this device without one.' : 'Check back soon.'}</div>
        ) : sent ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <Mail className="db-brandc" />
            <div style={{ fontWeight: 650 }}>Check your email</div>
            <div className="db-muted">We sent a sign-in link to <b style={{ color: 'var(--db-text)' }}>{email.trim()}</b>. Tap it on any device to finish signing in. Use the newest email if you asked more than once.</div>
            <button type="button" className="db-btn db-btn-ghost db-btn-sm" style={{ justifySelf: 'start', marginLeft: -10 }} onClick={() => setSent(false)}>Use a different email</button>
          </div>
        ) : (
          <form className="db-form" onSubmit={submit}>
            <div className="db-muted" style={{ fontSize: 14 }}>
              {who === 'tenant'
                ? 'Use the email your landlord has on file. We’ll email you a link — no password needed.'
                : useLink
                  ? 'We’ll email you a sign-in link. Handy if you forgot your password: once you’re in, set a new one in Settings.'
                  : 'Your books sync across your devices once you’re in.'}
            </div>
            <div className="db-field">
              <label className="db-label" htmlFor="si-email">Email</label>
              <input id="si-email" className="db-input" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </div>
            {!useLink && (
              <div className="db-field">
                <label className="db-label" htmlFor="si-password">Password</label>
                <input id="si-password" className="db-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            )}
            {msg && <div className="db-error" role="alert">{msg}</div>}
            <button type="submit" className="db-btn db-btn-primary" style={{ height: 44 }} disabled={busy}>{useLink ? (busy ? 'Sending…' : 'Email me a sign-in link') : (busy ? 'Signing in…' : 'Sign in')}</button>
            {who === 'landlord' && (
              <button type="button" className="db-linkbtn" style={{ justifySelf: 'start' }} onClick={() => { setUseLink((x) => !x); setMsg('') }}>
                {useLink ? 'Sign in with a password instead' : 'Forgot your password? Email me a link'}
              </button>
            )}
          </form>
        )}
        {who === 'landlord' && !configured && <Link href="/propman" className="db-btn db-btn-ghost db-btn-sm" style={{ justifySelf: 'start', marginLeft: -10 }}><ArrowLeft /> Back to PropMan</Link>}
      </div>
    </div>
  )
}
