import type { DayStatus } from '../lib/model'
import type { Palette } from './theme'

export function statusColors(c: Palette, s: DayStatus) {
  switch (s) {
    case 'complete': return { bg: c.done, fg: '#fff' }
    case 'partial': return { bg: c.partial, fg: '#fff' }
    case 'missed': return { bg: c.missed, fg: c.label2 }
    case 'open': return { bg: c.card, fg: c.accent }
    default: return { bg: c.future, fg: c.label3 }
  }
}
export const statusLabel = (s: DayStatus) => ({ complete: 'Complete', partial: 'Partial', missed: 'Missed', open: 'Today', future: 'Coming up' })[s]
