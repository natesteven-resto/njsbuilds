/**
 * Middleware — session refresh + route protection.
 *
 * Scoping (no leakage to unrelated apps):
 *  - '/'            — existing site password gate (preserved, unchanged)
 *  - '/filmroom'    — Film Room auth guard (exact match)
 *  - '/filmroom/*'  — Film Room auth guard
 *  - '/api/filmroom/*' — API auth guard (returns 401 JSON, no redirect)
 *  - '/money', '/money/*', '/api/money/*' — Money owner gate (see moneyGate)
 *  - Everything else — passes through with no Supabase calls
 *
 * Auth bypass paths (no redirect from these):
 *   /filmroom/login, /filmroom/signup — bypass + redirect-away-if-authed
 *   /filmroom/reset-password — bypass ONLY (recovery session must reach it)
 *   /filmroom/auth/callback  — bypass (PKCE exchange)
 *
 * Cookie propagation follows official @supabase/ssr pattern:
 *   - supabaseResponse = NextResponse.next({ request }) so downstream gets refreshed tokens
 *   - setAll mutates request cookies AND rebuilds supabaseResponse with full options
 *   - Redirects copy all cookies with full attributes from supabaseResponse
 *
 * Redirect safety: next= param must start with /filmroom (or equal /filmroom),
 *   no backslash, no control chars, no scheme, no protocol-relative.
 */

import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import { getFilmRoomConfig } from './lib/filmroom-config'
import { getMoneyDb, ownerState } from './lib/money/config'

const FILMROOM_BYPASS = new Set([
  '/filmroom/login',
  '/filmroom/signup',
  '/filmroom/reset-password', // must NOT redirect — recovery session sets password here
  '/filmroom/auth/callback',
])
const FILMROOM_REDIRECT_AWAY = new Set(['/filmroom/login', '/filmroom/signup'])

function safeFilmroomNext(raw: string | null): string {
  if (!raw) return '/filmroom'
  if (
    /[\x00-\x1f\\]/.test(raw) ||
    raw.startsWith('//') ||
    raw.includes(':') ||
    (!raw.startsWith('/filmroom/') && raw !== '/filmroom')
  ) return '/filmroom'
  return raw
}

function copyRefreshedCookies(from: NextResponse, to: NextResponse) {
  // Copy all refreshed cookies with full attributes
  from.cookies.getAll().forEach(cookie => {
    to.cookies.set(cookie)
  })
}

/**
 * Money gate. First line of defense only: every page and action re-checks the
 * owner on the server (lib/money/auth.ts), including the authenticator step.
 *
 *  - Bank webhook and scheduled jobs carry no user session; their handlers
 *    verify a signature / shared secret themselves.
 *  - Not configured yet: the app shows invented sample data. In production
 *    that preview sits behind the existing site password.
 *  - Configured: only the owner's verified session gets past this point.
 */
const MONEY_COOKIE = 'njs-money-auth'
const MONEY_SELF_VERIFIED = ['/api/money/plaid/webhook', '/api/money/cron/']

async function moneyGate(request: NextRequest) {
  const { pathname } = request.nextUrl
  const isApi = pathname.startsWith('/api/money/')
  if (MONEY_SELF_VERIFIED.some((p) => pathname === p || (p.endsWith('/') && pathname.startsWith(p)))) {
    return NextResponse.next()
  }

  const db = getMoneyDb()
  if (!db) {
    if (isApi) return NextResponse.json({ error: 'Not set up' }, { status: 404 })
    if (process.env.NODE_ENV === 'production' && request.cookies.get('njs_auth')?.value !== 'true') {
      return NextResponse.redirect(new URL('/login', request.url))
    }
    return NextResponse.next()
  }

  let response = NextResponse.next({ request })
  const supabase = createServerClient(db.url, db.anonKey, {
    cookieOptions: { name: MONEY_COOKIE, path: '/', sameSite: 'lax', httpOnly: true, secure: process.env.NODE_ENV === 'production' },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token ?? ''
  const user = token ? (await supabase.auth.getUser(token)).data.user : null
  const state = ownerState(user, token, db.ownerEmail)

  if (state === 'ok' || pathname === '/money/login') return response
  if (isApi) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const redirectResponse = NextResponse.redirect(new URL(state === 'needs_code' ? '/money/login?step=code' : '/money/login', request.url))
  copyRefreshedCookies(response, redirectResponse)
  return redirectResponse
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // ── Root password gate (existing, unchanged) ─────────────────────────────
  if (pathname === '/') {
    if (request.cookies.get('njs_auth')?.value !== 'true') {
      return NextResponse.redirect(new URL('/login', request.url))
    }
    return NextResponse.next()
  }

  // ── Money: single-owner finance app (its own database and login) ─────────
  if (pathname === '/money' || pathname.startsWith('/money/') || pathname.startsWith('/api/money/')) {
    return moneyGate(request)
  }

  // ── Scope: only handle Film Room paths ───────────────────────────────────
  const isFilmroomPage = pathname === '/filmroom' || pathname.startsWith('/filmroom/')
  const isFilmroomApi  = pathname.startsWith('/api/filmroom/')
  if (!isFilmroomPage && !isFilmroomApi) {
    return NextResponse.next() // unrelated app — zero Supabase calls
  }

  // Stripe sends signed server requests without a user session. The webhook
  // handler verifies the raw body and signature; all other APIs require login.
  if (pathname === '/api/filmroom/billing/webhook') {
    return NextResponse.next()
  }

  // ── Official @supabase/ssr pattern:
  //    Build supabaseResponse first; setAll rebuilds it so downstream
  //    receives all refreshed cookies via the mutated request object.
  let supabaseResponse = NextResponse.next({ request })

  let filmRoomConfig: ReturnType<typeof getFilmRoomConfig>
  try {
    filmRoomConfig = getFilmRoomConfig()
  } catch {
    return isFilmroomApi
      ? NextResponse.json({ error: 'Film Room account service is not configured' }, { status: 503 })
      : new NextResponse('Film Room is being set up. Please try again later.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
  }
  const supabase = createServerClient(filmRoomConfig.url, filmRoomConfig.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        // Mutate request so downstream middleware/handlers see refreshed tokens
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        // Rebuild response with mutated request, preserving all cookie attributes
        supabaseResponse = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        )
      },
    },
  })

  // getUser() — server-verifies token; never use getSession() for auth decisions
  const { data: { user } } = await supabase.auth.getUser()

  // ── API routes: 401 JSON, no redirect ────────────────────────────────────
  if (isFilmroomApi) {
    if (!user) {
      return new NextResponse(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    }
    return supabaseResponse
  }

  // ── Film Room pages ───────────────────────────────────────────────────────
  const isBypass         = FILMROOM_BYPASS.has(pathname)
  const isRedirectAway   = FILMROOM_REDIRECT_AWAY.has(pathname)

  if (!user && !isBypass) {
    const rawNext = pathname + request.nextUrl.search
    const next    = safeFilmroomNext(rawNext)
    const loginUrl = new URL('/filmroom/login', request.url)
    loginUrl.searchParams.set('next', next)

    const redirectResponse = NextResponse.redirect(loginUrl)
    copyRefreshedCookies(supabaseResponse, redirectResponse)
    return redirectResponse
  }

  // Only redirect authenticated user away from login/signup — NOT reset-password
  if (user && isRedirectAway) {
    const next = safeFilmroomNext(request.nextUrl.searchParams.get('next'))
    const redirectResponse = NextResponse.redirect(new URL(next, request.url))
    copyRefreshedCookies(supabaseResponse, redirectResponse)
    return redirectResponse
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/',
    '/filmroom',
    '/filmroom/:path*',
    '/api/filmroom/:path*',
    '/money',
    '/money/:path*',
    '/api/money/:path*',
  ],
}
