'use client'

import { useEffect, useState } from 'react'
import { getSupabase } from '../../_lib/cloud'
import { safePropManNext } from '@/lib/propman-config'

/**
 * Finishes an emailed sign-in link. The link carries the session in the #fragment (implicit flow),
 * so it works in whatever browser opens it. We store the session as cookies, then go on.
 */
export default function FinishSignIn() {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1))
    const next = safePropManNext(new URLSearchParams(window.location.search).get('next'))
    const loginPath = next.startsWith('/propman/portal') ? '/propman/portal/login' : '/propman/login'
    // Keep the tokens out of history and out of anything that reads the URL later.
    history.replaceState(null, '', window.location.pathname + window.location.search)
    const access_token = hash.get('access_token')
    const refresh_token = hash.get('refresh_token')
    const sb = getSupabase()
    if (!sb || !access_token || !refresh_token) {
      window.location.replace(loginPath + '?error=' + (hash.get('error_code') === 'otp_expired' || hash.get('error') ? 'link-expired' : 'missing-code'))
      return
    }
    void (async () => {
      const { error } = await sb.auth.setSession({ access_token, refresh_token })
      if (error) { setFailed(true); window.location.replace(loginPath + '?error=link-expired'); return }
      if (next.startsWith('/propman/portal')) await sb.rpc('portal_claim')
      window.location.replace(next)
    })()
  }, [])

  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div className="db-muted">{failed ? 'That link didn’t work. Taking you back…' : 'Signing you in…'}</div>
    </div>
  )
}
