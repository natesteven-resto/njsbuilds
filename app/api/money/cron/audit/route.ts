/**
 * Mondays: refresh the data, run the audit, email the report.
 * Called by the platform's scheduler with the shared secret.
 */

import { NextResponse } from 'next/server'

import { runAudit } from '@/lib/money/audit'
import { isCron } from '@/lib/money/auth'
import { getMode } from '@/lib/money/config'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(request: Request) {
  if (!isCron(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (getMode() !== 'live') return NextResponse.json({ ok: true, skipped: 'not set up' })
  try {
    const out = await runAudit('weekly')
    return NextResponse.json({ ok: true, id: out.id, usedAi: out.usedAi })
  } catch (e) {
    console.error('[money] weekly audit failed', e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
