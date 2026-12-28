'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { signIn, signOut, verifyCode } from '../actions'

export function LoginForm({ startAtCode }: { startAtCode: boolean }) {
  const router = useRouter()
  const [step, setStep] = useState<'password' | 'code'>(startAtCode ? 'code' : 'password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const enter = () => { router.replace('/money'); router.refresh() }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    start(async () => {
      if (step === 'password') {
        const r = await signIn(email, password)
        if (!r.ok) return setError(r.error)
        setPassword('')
        if (r.next === 'code') setStep('code')
        else enter()
      } else {
        const r = await verifyCode(code)
        if (!r.ok) return setError(r.error)
        enter()
      }
    })
  }

  return (
    <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
      {step === 'password' ? (
        <>
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Password</span>
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        </>
      ) : (
        <label className="field">
          <span>6-digit code from your authenticator app</span>
          <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ fontSize: 22, letterSpacing: '0.3em', textAlign: 'center' }} />
        </label>
      )}
      {error && <p role="alert" className="bad small">{error}</p>}
      <button className="btn primary" type="submit" disabled={pending || (step === 'code' && code.length !== 6)}>
        {pending ? 'Checking…' : step === 'password' ? 'Sign in' : 'Continue'}
      </button>
      {step === 'code' && (
        <button type="button" className="btn ghost sm" onClick={() => start(async () => { await signOut(); setStep('password'); setCode(''); setError(null) })}>
          Use a different account
        </button>
      )}
    </form>
  )
}
