import type { PayoffResult } from '@/lib/money/debt'
import { addMonths, fmtDuration, fmtMonth } from '@/lib/money/util'

import type { LineSeries } from './charts'

const when = (r: PayoffResult) => (r.feasible ? `${fmtMonth(r.debtFreeDate)} (${fmtDuration(r.months)})` : 'never at this payment')

/**
 * The three payoff paths as chart lines. The x-axis stops a little past the
 * slower of the first two, so a decades-long minimum-payment path runs off the
 * right edge instead of flattening the lines that matter.
 */
export function payoffLines(plan: PayoffResult, habits: PayoffResult | null, minimums: PayoffResult, asOf: string): {
  series: LineSeries[]
  labels: string[]
  steps: number
} {
  const longest = Math.max(plan.feasible ? plan.months : 60, habits?.feasible ? habits.months : 0)
  const steps = Math.min(601, Math.max(8, Math.ceil(longest * 1.18) + 2))
  const series: LineSeries[] = [{ name: 'Your plan', color: 'var(--s1)', values: plan.timeline.map((p) => p.balance), note: when(plan) }]
  if (habits && (habits.months !== plan.months || habits.totalInterest !== plan.totalInterest)) {
    series.push({ name: "Today's habits", color: 'var(--s2)', values: habits.timeline.map((p) => p.balance), note: when(habits) })
  }
  series.push({ name: 'Minimums only', color: 'var(--s3)', values: minimums.timeline.map((p) => p.balance), dashed: true, note: when(minimums) })
  return { series, labels: Array.from({ length: steps }, (_, i) => fmtMonth(addMonths(asOf, i))), steps }
}
