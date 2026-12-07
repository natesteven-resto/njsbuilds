'use client'

import { useEffect, useState } from 'react'

/**
 * Hands an emailed sign-in link to the iPhone app. The app asks for a link that lands here (through
 * /propman/auth/callback); the session is in the #fragment, which we pass to propman://auth.
 * Nothing is stored on this site.
 */
export default function OpenInApp() {
  const [target, setTarget] = useState<string | null>(null)
  const [problem, setProblem] = useState(false)

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1))
    history.replaceState(null, '', window.location.pathname)
    const access_token = hash.get('access_token')
    const refresh_token = hash.get('refresh_token')
    if (!access_token || !refresh_token) { setProblem(true); return }
    const url = 'propman://auth#' + new URLSearchParams({ access_token, refresh_token }).toString()
    setTarget(url)
    window.location.href = url
  }, [])

  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
      <div style={{ maxWidth: 340 }}>
        {problem ? (
          <>
            <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>That link didn’t work</h1>
            <p className="db-muted">It may have expired or been used already. Ask the app for a new one.</p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Opening PropMan…</h1>
            <p className="db-muted" style={{ margin: '0 0 20px' }}>Open this email on the iPhone that has PropMan. If the app doesn’t open, tap below.</p>
            {target && <a href={target} style={{ display: 'inline-block', padding: '12px 22px', borderRadius: 12, background: '#1f6f5c', color: '#fff', fontWeight: 600, textDecoration: 'none' }}>Open PropMan</a>}
          </>
        )}
      </div>
    </div>
  )
}
