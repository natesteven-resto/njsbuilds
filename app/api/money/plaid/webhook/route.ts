/**
 * The bank provider calls this when a connection has new data or needs
 * attention. There is no user session here, so nothing is trusted until the
 * signature on the request has been verified against the provider's key.
 */

import { after, NextResponse } from 'next/server'

import { getMode } from '@/lib/money/config'
import { addNotification, moneyDb } from '@/lib/money/db'
import { verifyWebhook } from '@/lib/money/plaid'
import { emailNewQuestions, syncAll } from '@/lib/money/sync'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const NEEDS_LOGIN = new Set(['PENDING_EXPIRATION', 'PENDING_DISCONNECT', 'USER_PERMISSION_REVOKED'])

export async function POST(request: Request) {
  if (getMode() !== 'live') return NextResponse.json({ error: 'Not set up' }, { status: 404 })
  const raw = await request.text()
  if (raw.length > 100_000 || !(await verifyWebhook(raw, request.headers.get('plaid-verification')))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let body: { webhook_type?: string; webhook_code?: string; item_id?: string; error?: { error_code?: string } | null }
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  const itemId = typeof body.item_id === 'string' ? body.item_id : null
  if (!itemId) return NextResponse.json({ ok: true })

  if (body.webhook_type === 'TRANSACTIONS' && body.webhook_code === 'SYNC_UPDATES_AVAILABLE') {
    // Answer right away; do the work after the response so the provider does not retry.
    after(async () => {
      try {
        await syncAll(itemId)
        await emailNewQuestions()
      } catch (e) {
        console.error('[money] webhook sync failed', e instanceof Error ? e.message : e)
      }
    })
  } else if (body.webhook_type === 'ITEM') {
    const code = body.webhook_code ?? ''
    const db = moneyDb()
    if (code === 'LOGIN_REPAIRED') {
      await db.from('money_items').update({ status: 'ok', error_code: null }).eq('provider_item_id', itemId)
    } else if (NEEDS_LOGIN.has(code) || (code === 'ERROR' && body.error?.error_code === 'ITEM_LOGIN_REQUIRED')) {
      const { data } = await db.from('money_items')
        .update({ status: 'login_required', error_code: body.error?.error_code ?? code })
        .eq('provider_item_id', itemId).neq('status', 'login_required').select('institution_name')
      for (const row of data ?? []) {
        await addNotification({
          kind: 'connection',
          title: `${row.institution_name} needs you to sign in again`,
          body: 'Until you reconnect it, its balances and transactions stop updating.',
          href: '/money/accounts',
        })
      }
    }
  }
  return NextResponse.json({ ok: true })
}
