'use client'

import type { Verdict } from '@/lib/money/types'

import { setVerdict } from '../actions'
import { ActionButton } from './shell'

/** Keep it / cut it / already cancelled, for one merchant. Pressing the active choice clears it. */
export function VerdictButtons({ merchantKey, label, verdict }: { merchantKey: string; label: string; verdict: Verdict | null }) {
  const opt = (v: Verdict, text: string) => (
    <ActionButton
      className={`btn sm${verdict === v ? ' on' : ''}`}
      run={() => setVerdict(merchantKey, label, verdict === v ? null : v)}
      title={verdict === v ? 'Press again to undo' : undefined}
    >
      {text}
    </ActionButton>
  )
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label={`Decision for ${label}`}>
      {opt('keep', 'Keep')}
      {opt('cut', 'Cut it')}
      {opt('cancelled', 'Cancelled')}
    </div>
  )
}
