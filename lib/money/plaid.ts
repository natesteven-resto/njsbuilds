/**
 * Money — bank data provider (Plaid). Server only.
 *
 * Read-only by construction: the only products requested are Transactions,
 * Liabilities and Investments. Nothing here can move money. Bank usernames and
 * passwords are entered in Plaid's own window and never reach this app; the
 * app holds only a per-bank access token, stored encrypted (see crypto.ts).
 */

import 'server-only'

import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto'

import { getPlaid, siteOrigin } from './config'

export class PlaidError extends Error {
  constructor(public code: string, public type: string, message: string, public status: number) {
    super(message)
  }
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const cfg = getPlaid()
  if (!cfg) throw new PlaidError('NOT_CONFIGURED', 'CONFIG', 'Bank connection is not configured', 503)
  const res = await fetch(cfg.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Plaid-Version': '2020-09-14' },
    body: JSON.stringify({ client_id: cfg.clientId, secret: cfg.secret, ...body }),
    cache: 'no-store',
    signal: AbortSignal.timeout(45_000),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new PlaidError(
      String(json.error_code ?? 'UNKNOWN'),
      String(json.error_type ?? 'UNKNOWN'),
      String(json.error_message ?? `Bank provider returned ${res.status}`),
      res.status,
    )
  }
  return json as T
}

export const webhookUrl = () => `${siteOrigin()}/api/money/plaid/webhook`

/**
 * A short-lived token that opens the bank-connection window.
 * Pass an access token to repair an existing connection instead of adding one.
 */
export async function createLinkToken(repairAccessToken?: string): Promise<string> {
  const redirect = process.env.PLAID_REDIRECT_URI
  const base = {
    client_name: 'NJS Money',
    language: 'en',
    country_codes: ['US'],
    user: { client_user_id: 'owner' },
    webhook: webhookUrl(),
    ...(redirect ? { redirect_uri: redirect } : {}),
  }
  const body = repairAccessToken
    ? { ...base, access_token: repairAccessToken }
    : {
        ...base,
        products: ['transactions'],
        required_if_supported_products: ['liabilities'],
        optional_products: ['investments'],
        transactions: { days_requested: 730 },
      }
  const out = await post<{ link_token: string }>('/link/token/create', body)
  return out.link_token
}

export async function exchangePublicToken(publicToken: string): Promise<{ accessToken: string; itemId: string }> {
  const out = await post<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: publicToken })
  return { accessToken: out.access_token, itemId: out.item_id }
}

export async function removeItem(accessToken: string): Promise<void> {
  await post('/item/remove', { access_token: accessToken })
}

export interface PlaidAccount {
  account_id: string
  name: string
  official_name: string | null
  mask: string | null
  type: string
  subtype: string | null
  balances: { current: number | null; available: number | null; limit: number | null }
}

export interface PlaidTxn {
  transaction_id: string
  pending_transaction_id: string | null
  account_id: string
  amount: number
  date: string
  name: string
  merchant_name: string | null
  original_description?: string | null
  pending: boolean
  personal_finance_category: { primary: string; detailed: string } | null
}

export interface SyncPage {
  added: PlaidTxn[]
  modified: PlaidTxn[]
  removed: { transaction_id: string }[]
  accounts: PlaidAccount[]
  next_cursor: string
  has_more: boolean
}

export function syncPage(accessToken: string, cursor: string | null): Promise<SyncPage> {
  return post<SyncPage>('/transactions/sync', {
    access_token: accessToken,
    ...(cursor ? { cursor } : {}),
    count: 500,
    options: { include_original_description: true, days_requested: 730 },
  })
}

export interface Liabilities {
  credit: {
    account_id: string | null
    aprs: { apr_percentage: number; apr_type: string; balance_subject_to_apr: number | null }[]
    minimum_payment_amount: number | null
    last_statement_balance: number | null
    next_payment_due_date: string | null
  }[] | null
  mortgage: { account_id: string; interest_rate: { percentage: number | null }; next_monthly_payment: number | null; next_payment_due_date: string | null }[] | null
  student: { account_id: string | null; interest_rate_percentage: number; minimum_payment_amount: number | null; next_payment_due_date: string | null }[] | null
}

/** Rates, minimums and due dates. Null when the bank does not share them for this connection. */
/**
 * Every account on the connection, with its latest known balance. The sync
 * feed lists only accounts that had transactions in that response, so this is
 * the list to trust.
 */
export async function getAccounts(accessToken: string): Promise<PlaidAccount[]> {
  const out = await post<{ accounts: PlaidAccount[] }>('/accounts/get', { access_token: accessToken })
  return out.accounts ?? []
}

export async function getLiabilities(accessToken: string): Promise<Liabilities | null> {
  try {
    const out = await post<{ liabilities: Liabilities }>('/liabilities/get', { access_token: accessToken })
    return out.liabilities
  } catch (e) {
    if (e instanceof PlaidError && e.code !== 'ITEM_LOGIN_REQUIRED') return null
    throw e
  }
}

// ─── Webhook verification ─────────────────────────────────────────────────

const b64urlJson = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Record<string, unknown>
const keyCache = new Map<string, { jwk: Record<string, unknown> | null; at: number }>()

/**
 * True only when the request provably came from Plaid: the signed token in the
 * header verifies against Plaid's published key, is fresh, and commits to the
 * exact bytes of the body.
 */
export async function verifyWebhook(rawBody: string, token: string | null): Promise<boolean> {
  try {
    if (!token) return false
    const [h, p, s] = token.split('.')
    if (!h || !p || !s) return false
    const header = b64urlJson(h)
    if (header.alg !== 'ES256' || typeof header.kid !== 'string') return false

    // Key ids are UUIDs. Anything else is not from Plaid and is not worth a lookup.
    if (!/^[0-9a-f-]{36}$/i.test(header.kid)) return false

    let entry = keyCache.get(header.kid)
    if (!entry || Date.now() - entry.at > (entry.jwk ? 3_600_000 : 300_000)) {
      // Unknown ids are remembered too, so repeating a made-up id costs one lookup, not one per request.
      let jwk: Record<string, unknown> | null = null
      try {
        jwk = (await post<{ key: Record<string, unknown> }>('/webhook_verification_key/get', { key_id: header.kid })).key ?? null
      } catch (e) {
        if (!(e instanceof PlaidError)) throw e
      }
      if (keyCache.size >= 200) keyCache.clear()
      entry = { jwk, at: Date.now() }
      keyCache.set(header.kid, entry)
    }
    if (!entry.jwk || entry.jwk.expired_at != null) return false

    const publicKey = createPublicKey({ key: entry.jwk as never, format: 'jwk' })
    const signed = Buffer.from(`${h}.${p}`)
    if (!verify('sha256', signed, { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))) return false

    const claims = b64urlJson(p)
    const iat = Number(claims.iat)
    if (!Number.isFinite(iat) || Math.abs(Date.now() / 1000 - iat) > 300) return false

    const want = Buffer.from(String(claims.request_body_sha256 ?? ''), 'hex')
    const got = createHash('sha256').update(rawBody, 'utf8').digest()
    return want.length === got.length && timingSafeEqual(want, got)
  } catch {
    return false
  }
}
