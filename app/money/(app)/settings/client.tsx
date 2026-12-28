'use client'

import { useState } from 'react'

import type { Profile } from '@/lib/money/types'

import { ActionButton, useToast } from '../../_ui/shell'
import { confirmAuthenticator, saveSettings, startAuthenticator } from '../../actions'

const s = (v: number | null) => (v == null ? '' : String(v))

export function ProfileForm({ profile, autoBuffer, autoExtra }: { profile: Profile; autoBuffer: string; autoExtra: string }) {
  const [f, setF] = useState({
    goals: profile.goals,
    occupation: profile.occupation,
    notes: profile.notes,
    employerMatchPct: s(profile.employerMatchPct),
    retirementContribPct: s(profile.retirementContribPct),
    bufferTarget: s(profile.bufferTarget),
    extraDebtMonthly: s(profile.extraDebtMonthly),
    strategy: profile.strategy,
    scope: profile.scope,
    reportEmail: profile.reportEmail,
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <label className="field">
        <span>Your goal, in your words</span>
        <textarea className="input" value={f.goals} onChange={set('goals')} maxLength={600} />
        <small>The Monday report is written against this.</small>
      </label>
      <div className="grid sm:grid-cols-2" style={{ gap: 14 }}>
        <label className="field">
          <span>What you do for work</span>
          <input className="input" value={f.occupation} onChange={set('occupation')} maxLength={120} placeholder="e.g. regional sales manager" />
          <small>Used only to suggest ways to raise income.</small>
        </label>
        <label className="field">
          <span>Send the Monday report to</span>
          <input className="input" type="email" value={f.reportEmail} onChange={set('reportEmail')} placeholder="Your sign-in email" />
        </label>
        <label className="field">
          <span>Employer retirement match (% of pay)</span>
          <input className="input" inputMode="decimal" value={f.employerMatchPct} onChange={set('employerMatchPct')} placeholder="Unknown" />
          <small>Enter 0 if there is none.</small>
        </label>
        <label className="field">
          <span>What you put in now (% of pay)</span>
          <input className="input" inputMode="decimal" value={f.retirementContribPct} onChange={set('retirementContribPct')} placeholder="Unknown" />
        </label>
        <label className="field">
          <span>Cash buffer to keep ($)</span>
          <input className="input" inputMode="decimal" value={f.bufferTarget} onChange={set('bufferTarget')} placeholder={`Automatic: ${autoBuffer}`} />
          <small>Cash above this is treated as available for debt.</small>
        </label>
        <label className="field">
          <span>Extra to debt each month ($)</span>
          <input className="input" inputMode="decimal" value={f.extraDebtMonthly} onChange={set('extraDebtMonthly')} placeholder={`Automatic: ${autoExtra}`} />
          <small>Leave blank to let the plan work it out from your cash flow.</small>
        </label>
        <label className="field">
          <span>Payoff order</span>
          <select className="input" value={f.strategy} onChange={set('strategy')}>
            <option value="recommended">Recommended (cheapest, with quick wins)</option>
            <option value="avalanche">Highest interest rate first</option>
            <option value="snowball">Smallest balance first</option>
          </select>
        </label>
        <label className="field">
          <span>The plan attacks</span>
          <select className="input" value={f.scope} onChange={set('scope')}>
            <option value="cards">Credit cards only</option>
            <option value="all">Cards and loans (not the mortgage)</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>Anything else your CFO should know</span>
        <textarea className="input" value={f.notes} onChange={set('notes')} maxLength={1500} placeholder="e.g. bonus every March, a kid starting college in two years, the truck is paid off in June" />
      </label>
      <div><ActionButton className="btn primary" working="Saving…" run={() => saveSettings(f)}>Save</ActionButton></div>
    </div>
  )
}

export function Authenticator({ on }: { on: boolean }) {
  const toast = useToast()
  const [setup, setSetup] = useState<{ factorId: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  if (on && !setup) return <p><span className="pill good">✓ On</span> <span className="sub">You are asked for a 6-digit code from your authenticator app every time you sign in.</span></p>

  const begin = async () => {
    setBusy(true)
    const r = await startAuthenticator()
    setBusy(false)
    if (r.ok) setSetup({ factorId: r.factorId, qr: r.qr, secret: r.secret })
    else toast(r.error)
  }

  if (!setup) {
    return (
      <div>
        <p className="sub">Adds a second lock: after your password, a 6-digit code from an app on your phone (Google Authenticator, 1Password, Authy). Strongly recommended for an app that reads your bank data.</p>
        <button className="btn primary" style={{ marginTop: 12 }} onClick={begin} disabled={busy}>{busy ? 'Starting…' : 'Turn on authenticator codes'}</button>
      </div>
    )
  }
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
      <p className="sub">Scan this with your authenticator app, then type the 6-digit code it shows.</p>
      {/* The QR arrives as an SVG data URL generated by the sign-in service. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} style={{ background: '#fff', borderRadius: 12, padding: 8 }} />
      <p className="small dim">Can&apos;t scan? Enter this key by hand: <code style={{ wordBreak: 'break-all' }}>{setup.secret}</code></p>
      <label className="field">
        <span>6-digit code</span>
        <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </label>
      <div><ActionButton className="btn primary" working="Checking…" disabled={code.length !== 6} run={() => confirmAuthenticator(setup.factorId, code)} onDone={() => setSetup(null)}>Confirm</ActionButton></div>
    </div>
  )
}
