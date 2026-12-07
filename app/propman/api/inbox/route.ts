/**
 * Receipts by email. The mail service (Postmark inbound) posts each email it receives here as JSON.
 * The company is found from the code in the address (inbox+CODE@…); the attachments, or the email
 * itself when there are none (most e-receipts), are handed to the database's inbox_drop(), which only
 * accepts a valid code. Nothing here can read anyone's books. The app moves the files into Files.
 */
import { createClient } from '@supabase/supabase-js'
import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getPropManConfig } from '@/lib/propman-config'
import { filesFromEmail, findCode, type Inbound } from '../../_lib/inboundmail'

export const maxDuration = 30

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** If PROPMAN_INBOX_SECRET is set, the mail service must send it (in the webhook URL's password or ?key=). */
function allowed(req: NextRequest): boolean {
  const secret = process.env.PROPMAN_INBOX_SECRET
  if (!secret) return true
  const key = req.nextUrl.searchParams.get('key')
  if (key && same(key, secret)) return true
  const auth = req.headers.get('authorization') ?? ''
  if (auth.startsWith('Basic ')) {
    const pass = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':').slice(1).join(':')
    if (pass && same(pass, secret)) return true
  }
  return false
}

export async function POST(request: NextRequest) {
  if (!allowed(request)) return NextResponse.json({ ok: false }, { status: 403 })
  const m = (await request.json().catch(() => null)) as Inbound | null
  // Anything we can't use is answered 200 so the mail service doesn't keep retrying it.
  if (!m || typeof m !== 'object') return NextResponse.json({ ok: false })
  const code = findCode(m)
  const files = code ? filesFromEmail(m) : []
  if (!code || !files.length) return NextResponse.json({ ok: false })

  const cfg = getPropManConfig()
  if (!cfg) return NextResponse.json({ ok: false, error: 'not set up' }, { status: 503 })
  const sb = createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data, error } = await sb.rpc('inbox_drop', { code, sender: m.FromFull?.Email ?? m.From ?? '', subject: m.Subject ?? '', files })
  if (error) return NextResponse.json({ ok: false, error: 'could not save' }, { status: 500 })
  return NextResponse.json({ ok: true, saved: data })
}
