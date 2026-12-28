/**
 * Money — who is allowed in. Server only.
 *
 * One person owns this app. A request is the owner's when all of these hold:
 *  1. it carries a session that the auth server confirms (getUser(), never
 *     the unverified cookie contents),
 *  2. the session's email is the configured owner email,
 *  3. if the owner has turned on an authenticator app, the session has passed
 *     that second step too.
 *
 * In sample mode (nothing configured) there is no owner and no real data; the
 * pages show invented numbers and every write is refused.
 */

import 'server-only'

import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

import { getMoneyDb, ownerState } from './config'

/** Its own cookie, so this login never mixes with another app on the site. */
export const MONEY_COOKIE = 'njs-money-auth'

export async function moneyAuthClient() {
  const cfg = getMoneyDb()
  if (!cfg) throw new Error('Money sign-in is not configured')
  const store = await cookies()
  return createServerClient(cfg.url, cfg.anonKey, {
    // httpOnly: no script on this site (this app's or any other page's) can read the session.
    cookieOptions: { name: MONEY_COOKIE, path: '/', sameSite: 'lax', httpOnly: true, secure: process.env.NODE_ENV === 'production' },
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options))
        } catch {
          // Server Components cannot set cookies; the middleware refreshes the session instead.
        }
      },
    },
  })
}

export type Access =
  | { mode: 'demo' }
  | { mode: 'live'; state: 'ok'; email: string }
  | { mode: 'live'; state: 'signed_out' | 'not_owner' | 'needs_code' }

export async function getAccess(): Promise<Access> {
  const cfg = getMoneyDb()
  if (!cfg) return { mode: 'demo' }
  const supabase = await moneyAuthClient()
  // Only the token is taken from the cookie. Who it belongs to, and whether an
  // authenticator is required, come back from the auth server for that token.
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token ?? ''
  if (!token) return { mode: 'live', state: 'signed_out' }
  const { data: { user } } = await supabase.auth.getUser(token)
  const state = ownerState(user, token, cfg.ownerEmail)
  return state === 'ok' ? { mode: 'live', state, email: cfg.ownerEmail } : { mode: 'live', state }
}

/** For pages: returns the mode, or sends the visitor to the sign-in page. */
export async function requireAccess(): Promise<'demo' | 'live'> {
  const a = await getAccess()
  if (a.mode === 'demo') return 'demo'
  if (a.state === 'ok') return 'live'
  redirect(a.state === 'needs_code' ? '/money/login?step=code' : '/money/login')
}

export class NotAllowed extends Error {
  constructor(public reason: 'sample' | 'signed_out') {
    super(reason === 'sample' ? 'This is sample data. Connect your accounts to make changes.' : 'Please sign in again.')
  }
}

/** For anything that reads or writes real data: throws unless this is the verified owner. */
export async function requireOwner(): Promise<void> {
  const a = await getAccess()
  if (a.mode === 'demo') throw new NotAllowed('sample')
  if (a.state !== 'ok') throw new NotAllowed('signed_out')
}

/** For scheduled jobs: the platform sends the shared secret as a bearer token. */
export function isCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const got = request.headers.get('authorization') ?? ''
  const want = `Bearer ${secret}`
  if (got.length !== want.length) return false
  let diff = 0
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i)
  return diff === 0
}

/** Whether the signed-in owner has an authenticator app turned on. */
export async function hasAuthenticator(): Promise<boolean> {
  if (!getMoneyDb()) return false
  try {
    const supabase = await moneyAuthClient()
    const { data } = await supabase.auth.mfa.listFactors()
    return !!data?.totp?.length
  } catch {
    return false
  }
}