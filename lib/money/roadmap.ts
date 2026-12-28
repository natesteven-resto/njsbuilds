/**
 * Money — the wealth roadmap: a fixed order of operations, and where you are on it.
 *
 * This is the widely used sequence (stop leaks → buffer → employer match →
 * high-interest debt → emergency fund → retirement rate → build). It says
 * which kind of account comes next, never which investment to buy.
 */

import type { DebtPlan } from './debt'
import type { LeakReport } from './leaks'
import type { Plan } from './plan'
import type { Profile } from './types'
import { addMonths, fmtMonth, round2, usd } from './util'

export interface Stage {
  id: 'leaks' | 'buffer' | 'match' | 'debt' | 'emergency' | 'retire' | 'build'
  title: string
  why: string
  status: 'done' | 'active' | 'next' | 'unknown'
  /** 0..1 when progress is measurable. */
  progress: number | null
  metric: string
  eta: string | null
}

export interface Roadmap {
  stages: Stage[]
  current: Stage['id']
  /** Monthly dollars that become free the month the plan's debts are gone. */
  freedMonthly: number
  /** What that monthly amount grows to if invested for 10 years, low and high assumption. */
  tenYear: { low: number; high: number; lowRate: number; highRate: number } | null
}

function futureValue(monthly: number, years: number, annualRate: number): number {
  const r = annualRate / 12
  const n = years * 12
  return round2(monthly * ((Math.pow(1 + r, n) - 1) / r))
}

export interface RoadmapInput {
  profile: Profile
  leaks: LeakReport
  plan: Plan
  debtPlan: DebtPlan
  cardDebt: number
  peakCardDebt: number
  cash: number
  coreSpend: number
  asOf: string
}

export function buildRoadmap(inp: RoadmapInput): Roadmap {
  const { profile, leaks, plan, debtPlan, cardDebt, peakCardDebt, cash, coreSpend, asOf } = inp
  const stages: Stage[] = []
  const rec = debtPlan.recommended
  const debtFree = cardDebt <= 0.5
  const debtDate = debtFree ? asOf : rec.debtFreeDate

  const easy = leaks.leaks.filter((l) => (l.impact === 'none' || l.impact === 'low') && l.kind !== 'interest')
  const easyMonthly = round2(easy.reduce((a, l) => a + l.annualSaving, 0) / 12)
  stages.push({
    id: 'leaks',
    title: 'Stop the leaks',
    why: 'Fees, forgotten subscriptions and idle cash cost money without improving anything. Fixing them funds every later step.',
    status: easyMonthly < 25 ? 'done' : 'active',
    progress: null,
    metric: easyMonthly < 25 ? 'No easy leaks left' : `${usd(easyMonthly)} a month available from painless fixes`,
    eta: null,
  })

  const bufferDone = plan.bufferNow >= plan.bufferTarget
  stages.push({
    id: 'buffer',
    title: 'Cash buffer',
    why: 'A small cushion so a car repair does not go back on a card and undo the progress.',
    status: bufferDone ? 'done' : 'active',
    progress: plan.bufferTarget > 0 ? Math.min(1, plan.bufferNow / plan.bufferTarget) : 1,
    metric: `${usd(plan.bufferNow)} of ${usd(plan.bufferTarget)}`,
    eta: bufferDone || plan.bufferMonthly <= 0 ? null : fmtMonth(addMonths(asOf, Math.ceil((plan.bufferTarget - plan.bufferNow) / plan.bufferMonthly))),
  })

  const match = profile.employerMatchPct
  const contrib = profile.retirementContribPct
  stages.push({
    id: 'match',
    title: 'Employer retirement match',
    why: 'A match is an instant return on your own money. It is the one thing worth doing even while paying off cards.',
    status: match == null || contrib == null ? 'unknown' : match === 0 || contrib >= match ? 'done' : 'active',
    progress: match && contrib != null ? Math.min(1, contrib / match) : null,
    metric:
      match == null || contrib == null
        ? 'Tell me your match and what you contribute, in Settings'
        : match === 0
          ? 'No match offered'
          : `Contributing ${contrib}% against a ${match}% match`,
    eta: null,
  })

  stages.push({
    id: 'debt',
    title: 'Card debt to zero',
    why: `At an average ${debtPlan.weightedApr}% there is no investment that reliably beats paying this off.`,
    status: debtFree ? 'done' : 'active',
    progress: peakCardDebt > 0 ? Math.max(0, Math.min(1, 1 - cardDebt / peakCardDebt)) : debtFree ? 1 : 0,
    metric: debtFree ? 'No card balances' : `${usd(cardDebt)} left`,
    eta: debtFree ? null : rec.feasible ? fmtMonth(rec.debtFreeDate) : 'not at this payment',
  })

  const freedMonthly = round2(debtPlan.monthlyBudget + plan.bufferMonthly)
  const emergencyTarget = round2(coreSpend * 3)
  const emergencyDone = debtFree && cash >= emergencyTarget
  const emergencyGap = Math.max(0, emergencyTarget - Math.max(cash, plan.bufferTarget))
  stages.push({
    id: 'emergency',
    title: 'Three months of expenses',
    why: 'With no card payments, the same monthly amount fills a full emergency fund quickly.',
    status: emergencyDone ? 'done' : 'next',
    progress: emergencyTarget > 0 ? Math.min(1, cash / emergencyTarget) : null,
    metric: `${usd(cash)} of ${usd(emergencyTarget)}`,
    eta: emergencyDone || freedMonthly <= 0 || !rec.feasible ? null : fmtMonth(addMonths(debtDate, Math.ceil(emergencyGap / freedMonthly))),
  })

  stages.push({
    id: 'retire',
    title: 'Retirement savings at 15% of income',
    why: 'The common benchmark for retiring on time. Tax-advantaged accounts come first.',
    status: contrib == null ? 'unknown' : contrib >= 15 ? 'done' : 'next',
    progress: contrib != null ? Math.min(1, contrib / 15) : null,
    metric: contrib == null ? 'Tell me what you contribute, in Settings' : `${contrib}% today`,
    eta: null,
  })

  stages.push({
    id: 'build',
    title: 'Build wealth',
    why: 'Remaining loans, then the freed-up cash flow goes to long-term investing and goals.',
    status: 'next',
    progress: null,
    metric: freedMonthly > 0 ? `${usd(freedMonthly)} a month becomes yours to direct` : 'Starts when the cards are gone',
    eta: null,
  })

  const order: Stage['id'][] = ['leaks', 'buffer', 'match', 'debt', 'emergency', 'retire', 'build']
  const current = order.find((id) => stages.find((s) => s.id === id)?.status === 'active') ?? order.find((id) => stages.find((s) => s.id === id)?.status === 'next') ?? 'build'

  return {
    stages,
    current,
    freedMonthly,
    tenYear: freedMonthly > 0
      ? { low: futureValue(freedMonthly, 10, 0.05), high: futureValue(freedMonthly, 10, 0.08), lowRate: 5, highRate: 8 }
      : null,
  }
}
