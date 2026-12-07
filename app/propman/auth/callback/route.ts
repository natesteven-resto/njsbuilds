/**
 * PropMan auth callback, then lands inside /propman. Two kinds of link arrive here:
 * - token_hash (our email template): verified on the server, so it works in any browser or device,
 *   including Gmail's in-app browser on a phone.
 * - code (PKCE link): only works in the browser that asked for it.
 * - neither: the implicit-flow link we send (works on any device). Its session is in the #fragment,
 *   which the server never sees; the browser keeps the fragment across this redirect, and
 *   /propman/auth/finish reads it.
 * Tenants are linked to their tenancy here (portal_claim) so the portal works on first sign-in.
 */
import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { getPropManConfig, safePropManNext } from '@/lib/propman-config'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type')
  const next = safePropManNext(searchParams.get('next'))
  const loginPath = next.startsWith('/propman/portal') ? '/propman/portal/login' : '/propman/login'
  const cfg = getPropManConfig()
  // A link the iPhone app asked for: hand the session to the app, not this browser.
  if (!code && !tokenHash && next === '/propman/auth/app') return NextResponse.redirect(new URL('/propman/auth/app', request.url))
  if (cfg && !code && !tokenHash) {
    const url = new URL('/propman/auth/finish', request.url)
    url.searchParams.set('next', next)
    return NextResponse.redirect(url)
  }
  if (!cfg) {
    const url = new URL(loginPath, request.url)
    url.searchParams.set('error', 'not-configured')
    return NextResponse.redirect(url)
  }

  const response = NextResponse.redirect(new URL(next, request.url))
  const supabase = createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll() { return request.cookies.getAll() },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const { error } = tokenHash
    ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type === 'signup' || type === 'magiclink' ? type : 'email' })
    : await supabase.auth.exchangeCodeForSession(code!)
  if (error) {
    const url = new URL(loginPath, request.url)
    url.searchParams.set('error', 'link-expired')
    return NextResponse.redirect(url)
  }
  if (next.startsWith('/propman/portal')) await supabase.rpc('portal_claim')
  return response
}
