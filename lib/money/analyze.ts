/**
 * Money — run every engine over a snapshot and return one object the pages
 * (and the AI audit) read from. Pure: same snapshot in, same analysis out.
 */

import { type Cashflow, computeCashflow } from './cashflow'
import { type DebtInput, type DebtPlan, buildDebtPlan, debtsFromAccounts } from './debt'
import { type LeakReport, findLeaks } from './leaks'
import { type Plan, addPaydayAutomation, buildPlan, defaultBuffer } from './plan'
import { type Stream, detectStreams } from './recurring'
import { type Roadmap, buildRoadmap } from './roadmap'
import type { Review, Snapshot } from './types'
import { addDays, round2 } from './util'

export interface WeekSummary {
  start: string
  end: string
  spend: number
  income: number
  /** Same measure for the 7 days before, for comparison. */
  prevSpend: number
  topCategories: { category: string; amount: number }[]
  largest: { date: string; merchant: string; amount: number; category: string }[]
  count: number
}

export interface Analysis {
  asOf: string
  mode: Snapshot['mode']
  /** True when there is nothing to analyze yet (no accounts connected). */
  empty: boolean
  cash: number
  invested: number
  cardDebt: number
  loanDebt: number
  totalDebt: number
  netWorth: number
  /** Card balances as a share of card limits, 0..1, or null when limits are unknown. */
  utilization: number | null
  peakCardDebt: number
  streams: Stream[]
  cashflow: Cashflow
  leaks: LeakReport
  plan: Plan
  /** The payoff plan at the monthly plan's extra payment. This is "the plan". */
  debtPlan: DebtPlan
  /** The payoff at today's habits, with no trims. Shows what the cuts are worth. */
  debtPlanNow: DebtPlan
  cardDebts: DebtInput[]
  roadmap: Roadmap
  week: WeekSummary
  openReviews: Review[]
}

function weekSummary(snap: Snapshot): WeekSummary {
  const end = snap.asOf
  const start = addDays(end, -6)
  const prevStart = addDays(start, -7)
  let spend = 0, income = 0, prevSpend = 0, count = 0
  const byCat = new Map<string, number>()
  const largest: WeekSummary['largest'] = []
  for (const t of snap.transactions) {
    if (t.pending || t.date > end || t.date < prevStart) continue
    const moving = t.category === 'transfer' || t.category === 'cc_payment' || t.category === 'savings'
    if (moving) continue
    if (t.date >= start) {
      if (t.category === 'income') { income += -t.amount; continue }
      spend += t.amount
      count++
      byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount)
      if (t.amount > 0) largest.push({ date: t.date, merchant: t.merchant, amount: t.amount, category: t.category })
    } else if (t.category !== 'income') {
      prevSpend += t.amount
    }
  }
  return {
    start,
    end,
    spend: round2(spend),
    income: round2(income),
    prevSpend: round2(prevSpend),
    topCategories: [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([category, amount]) => ({ category, amount: round2(amount) })),
    largest: largest.sort((a, b) => b.amount - a.amount).slice(0, 8),
    count,
  }
}

export function analyze(snap: Snapshot): Analysis {
  const { accounts, transactions, rules, profile, asOf } = snap
  const live = accounts.filter((a) => !a.hidden)
  const total = (pred: (a: (typeof live)[number]) => boolean) => round2(live.filter(pred).reduce((s, a) => s + a.balance, 0))

  const cash = total((a) => a.type === 'depository')
  const invested = total((a) => a.type === 'investment')
  const cardDebt = total((a) => a.type === 'credit')
  const loanDebt = total((a) => a.type === 'loan')
  const cards = live.filter((a) => a.type === 'credit')
  const limits = cards.reduce((s, a) => s + (a.creditLimit ?? 0), 0)
  const utilization = limits > 0 && cards.every((a) => a.creditLimit) ? round2(cardDebt / limits) : null

  const streams = detectStreams(transactions, rules, asOf)
  const cashflow = computeCashflow(transactions, asOf)
  const cardDebts = debtsFromAccounts(live, 'cards')
  const planDebts = debtsFromAccounts(live, profile.scope)
  const loanDebts = planDebts.filter((d) => d.kind === 'loan')
  const bufferTarget = profile.bufferTarget ?? defaultBuffer(cashflow.avg.coreSpend)

  const leaks = findLeaks({ accounts: live, transactions, cashflow, streams, cardDebts, bufferTarget, asOf })
  const basePlan = buildPlan({ accounts: live, cashflow, streams, leaks, cardDebts, loanDebts, profile })
  const debtPlan = buildDebtPlan(planDebts, basePlan.extraDebt, asOf, profile.strategy)
  const plan = addPaydayAutomation(basePlan, debtPlan.attackOrder)
  const debtPlanNow = buildDebtPlan(planDebts, plan.extraDebtNow, asOf, profile.strategy)

  const peakCardDebt = Math.max(cardDebt, ...snap.history.map((h) => h.debt))
  const roadmap = buildRoadmap({ profile, leaks, plan, debtPlan, cardDebt, peakCardDebt, cash, coreSpend: cashflow.avg.coreSpend, asOf })

  return {
    asOf,
    mode: snap.mode,
    empty: accounts.length === 0,
    cash,
    invested,
    cardDebt,
    loanDebt,
    totalDebt: round2(cardDebt + loanDebt),
    netWorth: round2(cash + invested - cardDebt - loanDebt),
    utilization,
    peakCardDebt,
    streams,
    cashflow,
    leaks,
    plan,
    debtPlan,
    debtPlanNow,
    cardDebts,
    roadmap,
    week: weekSummary(snap),
    openReviews: snap.reviews.filter((r) => r.status === 'open'),
  }
}
