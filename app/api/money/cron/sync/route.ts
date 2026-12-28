/**
 * Daily: pull new bank data and send any new "What's this?" questions.
 * Called by the platform's scheduler with the shared secret.
 */

import { NextResponse } from 'next/server'

import { isCron } from '@/lib/money/auth'
import { getMode } from '@/lib/money/config'
import { emailNewQuestions, syncAll } from '@/lib/money/sync'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(request: Request) {
  if (!isCron(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (getMode() !== 'live') return NextResponse.json({ ok: true, skipped: 'not set up' })
  try {
    const r = await syncAll()
    const emailed = await emailNewQuestions()
    return NextResponse.json({ ok: true, items: r.items, added: r.added, newQuestions: r.newQuestions, emailed, problems: r.problems.length })
  } catch (e) {
    console.error('[money] daily sync failed', e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
