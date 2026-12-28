/**
 * Money — configuration. Server-side only (reads secrets).
 *
 * The app runs in one of two modes:
 *  - 'live': the database and owner are configured. Every page and API route
 *    requires the owner's signed-in session.
 *  - 'demo': nothing is configured yet. The app shows invented sample data,
 *    read-only. Demo mode has no database client at all, so it cannot reach
 *    real data even by mistake.
 */

export interface MoneyDb {
  url: string
  anonKey: string
  serviceKey: string
  ownerEmail: string
}

export function getMoneyDb(): MoneyDb | null {
  const url = process.env.NEXT_PUBLIC_MONEY_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_MONEY_SUPABASE_ANON_KEY
  const serviceKey = process.env.MONEY_SUPABASE_SERVICE_ROLE_KEY
  const ownerEmail = process.env.MONEY_OWNER_EMAIL
  if (!url || !anonKey || !serviceKey || !ownerEmail) return null
  return { url: new URL(url).origin, anonKey, serviceKey, ownerEmail: ownerEmail.trim().toLowerCase() }
}

export const getMode = (): 'live' | 'demo' => (getMoneyDb() ? 'live' : 'demo')

export interface PlaidConfig {
  clientId: string
  secret: string
  env: 'sandbox' | 'production'
  baseUrl: string
}

export function getPlaid(): PlaidConfig | null {
  const clientId = process.env.PLAID_CLIENT_ID
  const secret = process.env.PLAID_SECRET
  if (!clientId || !secret) return null
  const env = process.env.PLAID_ENV === 'production' ? 'production' : 'sandbox'
  return { clientId, secret, env, baseUrl: `https://${env}.plaid.com` }
}

export const moneyTz = () => process.env.MONEY_TZ || 'America/Chicago'

/** Public origin of the site, for links in emails and bank redirects. */
export function siteOrigin(): string {
  const explicit = process.env.MONEY_SITE_URL
  if (explicit) return explicit.replace(/\/$/, '')
  if (process.env.VERCEL_ENV === 'production') return 'https://www.njsbuilds.com'
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return 'http://localhost:3000'
}

/** What is configured, without revealing any values. Shown on the Settings page. */
export function setupStatus() {
  return {
    database: !!getMoneyDb(),
    encryption: !!process.env.MONEY_ENCRYPTION_KEY,
    bank: !!getPlaid(),
    bankEnv: getPlaid()?.env ?? null,
    ai: !!process.env.ANTHROPIC_API_KEY,
    email: !!process.env.RESEND_API_KEY,
    cron: !!process.env.CRON_SECRET,
  }
}
export type SetupStatus = ReturnType<typeof setupStatus>

// ─── Who counts as the owner ──────────────────────────────────────────────
// Shared by the middleware and the server-side check so the two cannot drift.

/** The fields of a user record as returned by the auth server (never read from the cookie). */
export interface VerifiedUser {
  email?: string | null
  email_confirmed_at?: string | null
  factors?: { status: string }[] | null
}

export type OwnerState = 'ok' | 'signed_out' | 'not_owner' | 'needs_code'

/** The assurance level inside an access token the auth server has already accepted. */
function tokenAal(accessToken: string): string | null {
  try {
    const part = accessToken.split('.')[1] ?? ''
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { aal?: unknown }
    return typeof claims.aal === 'string' ? claims.aal : null
  } catch {
    return null
  }
}

/**
 * Decide from server-verified facts only. `user` must be the auth server's
 * answer for `accessToken` itself. Whether a second step is required comes
 * from that answer, not from the session cookie, which a browser can edit.
 * Anything unreadable counts as not signed in.
 */
export function ownerState(user: VerifiedUser | null, accessToken: string, ownerEmail: string): OwnerState {
  if (!user || !accessToken) return 'signed_out'
  if (!user.email_confirmed_at || (user.email ?? '').toLowerCase() !== ownerEmail) return 'not_owner'
  const hasAuthenticator = (user.factors ?? []).some((f) => f.status === 'verified')
  if (hasAuthenticator && tokenAal(accessToken) !== 'aal2') return 'needs_code'
  return 'ok'
}
