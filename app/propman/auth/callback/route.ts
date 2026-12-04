/**
 * PropMan auth callback: exchanges the magic-link code for a session (PKCE), then lands inside /propman.
 * Tenants are linked to their tenancy here (portal_claim) so the portal works on first sign-in.
 */
import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { getPropManConfig, safePropManNext } from '@/lib/propman-config'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const next = safePropManNext(searchParams.get('next'))
  const loginPath = next.startsWith('/propman/portal') ? '/propman/portal/login' : '/propman/login'
  const cfg = getPropManConfig()
  if (!code || !cfg) {
    const url = new URL(loginPath, request.url)
    url.searchParams.set('error', cfg ? 'missing-code' : 'not-configured')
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
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    const url = new URL(loginPath, request.url)
    url.searchParams.set('error', 'link-expired')
    return NextResponse.redirect(url)
  }
  if (next.startsWith('/propman/portal')) await supabase.rpc('portal_claim')
  return response
}
