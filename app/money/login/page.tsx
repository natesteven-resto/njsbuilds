import { redirect } from 'next/navigation'

import { getAccess } from '@/lib/money/auth'

import { LoginForm } from './form'

export const metadata = { title: 'Sign in' }
export const dynamic = 'force-dynamic'

export default async function MoneyLogin() {
  const access = await getAccess()
  if (access.mode === 'demo' || access.state === 'ok') redirect('/money')

  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 380 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 22, fontWeight: 750, fontSize: 20, letterSpacing: '-0.02em' }}>
          <span aria-hidden style={{ width: 32, height: 32, borderRadius: 9, background: 'var(--m-accent)', color: 'var(--m-accent-ink)', display: 'grid', placeItems: 'center' }}>$</span>
          Money
        </div>
        <div className="card" style={{ padding: 24 }}>
          <h1 className="h1" style={{ fontSize: 22 }}>{access.state === 'needs_code' ? 'One more step' : 'Sign in'}</h1>
          <p className="sub small" style={{ margin: '6px 0 18px' }}>
            {access.state === 'not_owner' ? 'That account does not have access to this app.' : 'Private. One owner.'}
          </p>
          <LoginForm startAtCode={access.state === 'needs_code'} />
        </div>
      </div>
    </main>
  )
}
