/**
 * Money — the debt payoff simulator.
 *
 * Pure month-by-month arithmetic. No AI anywhere in here: the dates and
 * interest totals the app shows are computed, not estimated by a model.
 *
 * Runs in the browser too (the "what if I add $200" slider), so it must stay
 * dependency-free.
 */

import type { Account } from './types'
import { addMonths, round2 } from './util'

export interface DebtInput {
  id: string
  name: string
  kind: 'card' | 'loan'
  balance: number
  apr: number
  minPayment: number
  /** True when the minimum is our estimate because the bank did not report one. */
  minEstimated: boolean
  /** True when no APR is known and a typical card rate was assumed. */
  aprAssumed: boolean
  promoApr: number | null
  promoEnds: string | null
}

export type Strategy = 'avalanche' | 'snowball' | 'hybrid' | 'minimum'

export interface PayoffStep {
  id: string
  name: string
  month: number
  date: string
  interest: number
}

export interface TimelinePoint {
  month: number
  date: string
  balance: number
  interest: number
  balances: Record<string, number>
}

export interface PayoffResult {
  strategy: Strategy
  /** False when the debts never reach zero within 50 years at this payment. */
  feasible: boolean
  months: number
  debtFreeDate: string
  totalInterest: number
  totalPaid: number
  monthlyBudget: number
  order: PayoffStep[]
  timeline: TimelinePoint[]
  firstTarget: string | null
}

/** Typical card APR used only when the bank reports none and the user has not entered one. */
export const ASSUMED_CARD_APR = 24.99
const MAX_MONTHS = 600
const CARD_FLOOR = 35

/** What a card issuer asks for: 1% of the balance plus the month's interest, with a dollar floor. */
export function issuerMinimum(balance: number, apr: number): number {
  if (balance <= 0) return 0
  return round2(Math.min(balance, Math.max(CARD_FLOOR, balance * 0.01 + (balance * apr) / 1200)))
}

export function debtsFromAccounts(accounts: Account[], scope: 'cards' | 'all'): DebtInput[] {
  const out: DebtInput[] = []
  for (const a of accounts) {
    if (a.hidden || a.balance <= 0.5) continue
    const isCard = a.type === 'credit'
    const isLoan = a.type === 'loan' && a.subtype !== 'mortgage'
    if (!isCard && !(scope === 'all' && isLoan)) continue
    const aprAssumed = a.apr == null
    const apr = a.apr ?? (isCard ? ASSUMED_CARD_APR : 8)
    const est = isCard ? issuerMinimum(a.balance, apr) : round2((a.balance * apr) / 1200 + a.balance / 48)
    out.push({
      id: a.id,
      name: a.mask ? `${a.name} ••${a.mask}` : a.name,
      kind: isCard ? 'card' : 'loan',
      balance: a.balance,
      apr,
      minPayment: a.minPayment && a.minPayment > 0 ? a.minPayment : est,
      minEstimated: !(a.minPayment && a.minPayment > 0),
      aprAssumed,
      promoApr: a.promoApr,
      promoEnds: a.promoEnds,
    })
  }
  return out
}

/** The rate a debt is actually charging on a date (a promo rate while it lasts). */
export function aprOn(d: DebtInput, date: string): number {
  return d.promoApr != null && d.promoEnds && date < d.promoEnds ? d.promoApr : d.apr
}
/** The rate to rank by: a promo rate only counts while it has more than 3 months left. */
export function rankApr(d: DebtInput, date: string): number {
  return d.promoApr != null && d.promoEnds && addMonths(date, 3) < d.promoEnds ? d.promoApr : d.apr
}

export function simulate(debts: DebtInput[], monthlyBudget: number, strategy: Strategy, start: string): PayoffResult {
  const bal = new Map(debts.map((d) => [d.id, d.balance]))
  const paidInterest = new Map(debts.map((d) => [d.id, 0]))
  const minimums = debts.reduce((a, d) => a + d.minPayment, 0)
  // You can never plan to pay less than the minimums.
  const budget = strategy === 'minimum' ? 0 : Math.max(monthlyBudget, minimums)
  const order: PayoffStep[] = []
  const snap = (): Record<string, number> => Object.fromEntries(debts.map((d) => [d.id, round2(bal.get(d.id) ?? 0)]))
  const total = () => debts.reduce((a, d) => a + (bal.get(d.id) ?? 0), 0)
  const timeline: TimelinePoint[] = [{ month: 0, date: start, balance: round2(total()), interest: 0, balances: snap() }]

  let totalInterest = 0
  let totalPaid = 0
  let firstTarget: string | null = null
  let month = 0

  while (total() > 0.005 && month < MAX_MONTHS) {
    month++
    const date = addMonths(start, month)
    const prev = addMonths(start, month - 1)
    let monthInterest = 0
    const open = debts.filter((d) => (bal.get(d.id) ?? 0) > 0.005)

    for (const d of open) {
      const i = ((bal.get(d.id) ?? 0) * aprOn(d, prev)) / 1200
      bal.set(d.id, (bal.get(d.id) ?? 0) + i)
      paidInterest.set(d.id, (paidInterest.get(d.id) ?? 0) + i)
      monthInterest += i
    }

    const pay = (d: DebtInput, amt: number): number => {
      const b = bal.get(d.id) ?? 0
      const p = Math.min(b, Math.max(amt, 0))
      bal.set(d.id, b - p)
      totalPaid += p
      return p
    }

    if (strategy === 'minimum') {
      for (const d of open) {
        const b = bal.get(d.id) ?? 0
        // Card minimums shrink with the balance, which is exactly why they take decades.
        const principalBefore = b - (b * aprOn(d, prev)) / (1200 + aprOn(d, prev))
        const m = d.kind === 'card'
          ? Math.min(b, Math.max(CARD_FLOOR, principalBefore * 0.01 + (b - principalBefore)))
          : d.minPayment
        pay(d, m)
      }
    } else {
      let left = budget
      for (const d of open) left -= pay(d, Math.min(d.minPayment, left))
      while (left > 0.005) {
        const still = debts.filter((d) => (bal.get(d.id) ?? 0) > 0.005)
        if (!still.length) break
        let target: DebtInput
        if (strategy === 'snowball') {
          target = still.reduce((a, b) => ((bal.get(b.id) ?? 0) < (bal.get(a.id) ?? 0) ? b : a))
        } else {
          const byRate = (a: DebtInput, b: DebtInput) =>
            rankApr(b, prev) - rankApr(a, prev) || (bal.get(a.id) ?? 0) - (bal.get(b.id) ?? 0)
          target = [...still].sort(byRate)[0]
          if (strategy === 'hybrid') {
            // A balance small enough to erase this month is killed first: it frees
            // its minimum for the big target at almost no interest cost.
            const quick = still.filter((d) => (bal.get(d.id) ?? 0) <= left).sort((a, b) => (bal.get(a.id) ?? 0) - (bal.get(b.id) ?? 0))
            if (quick.length && quick[0].id !== target.id) target = quick[0]
          }
        }
        if (firstTarget == null) firstTarget = target.id
        left -= pay(target, left)
      }
    }

    for (const d of open) {
      if ((bal.get(d.id) ?? 0) <= 0.005 && !order.some((o) => o.id === d.id)) {
        bal.set(d.id, 0)
        order.push({ id: d.id, name: d.name, month, date, interest: round2(paidInterest.get(d.id) ?? 0) })
      }
    }
    totalInterest += monthInterest
    timeline.push({ month, date, balance: round2(total()), interest: round2(monthInterest), balances: snap() })
  }

  const feasible = total() <= 0.005
  return {
    strategy,
    feasible,
    months: month,
    debtFreeDate: addMonths(start, month),
    totalInterest: round2(totalInterest),
    totalPaid: round2(totalPaid),
    monthlyBudget: round2(strategy === 'minimum' ? minimums : budget),
    order,
    timeline,
    firstTarget,
  }
}

export interface DebtPlan {
  debts: DebtInput[]
  totalDebt: number
  minimums: number
  /** Extra on top of minimums the plan assumes. */
  extra: number
  monthlyBudget: number
  /** Interest the balances cost per year at today's rates if nothing changes. */
  annualInterest: number
  weightedApr: number
  minimumOnly: PayoffResult
  avalanche: PayoffResult
  snowball: PayoffResult
  hybrid: PayoffResult
  recommended: PayoffResult
  recommendedWhy: string
  /** Debts in the order the recommended strategy finishes them. */
  attackOrder: DebtInput[]
  /** What one more $100 a month buys under the recommended strategy. */
  per100: { months: number; interest: number }
  hasAssumedApr: boolean
}

export function buildDebtPlan(
  debts: DebtInput[],
  extra: number,
  start: string,
  prefer: 'recommended' | 'avalanche' | 'snowball' = 'recommended',
): DebtPlan {
  const totalDebt = round2(debts.reduce((a, d) => a + d.balance, 0))
  const minimums = round2(debts.reduce((a, d) => a + d.minPayment, 0))
  const x = Math.max(0, extra)
  const budget = round2(minimums + x)
  const annualInterest = round2(debts.reduce((a, d) => a + (d.balance * aprOn(d, start)) / 100, 0))
  const weightedApr = totalDebt > 0 ? round2(debts.reduce((a, d) => a + d.balance * d.apr, 0) / totalDebt) : 0

  const minimumOnly = simulate(debts, 0, 'minimum', start)
  const avalanche = simulate(debts, budget, 'avalanche', start)
  const snowball = simulate(debts, budget, 'snowball', start)
  const hybrid = simulate(debts, budget, 'hybrid', start)

  let recommended = avalanche
  let recommendedWhy =
    'Highest interest rate first. Every extra dollar goes where it stops the most interest, so this is the cheapest and fastest order.'
  if (prefer === 'snowball') {
    recommended = snowball
    recommendedWhy = 'Smallest balance first, as you chose. It costs more interest than rate order, but clears accounts sooner.'
  } else if (prefer === 'recommended' && hybrid.feasible && hybrid.firstTarget !== avalanche.firstTarget
    && hybrid.totalInterest <= avalanche.totalInterest + 25 && hybrid.months <= avalanche.months) {
    recommended = hybrid
    recommendedWhy =
      'Rate order, with one twist: a balance small enough to erase in a single month goes first. That closes an account and frees its minimum payment for the expensive card, at no real interest cost.'
  }

  const plus = simulate(debts, budget + 100, recommended.strategy, start)
  return {
    debts,
    totalDebt,
    minimums,
    extra: x,
    monthlyBudget: budget,
    annualInterest,
    weightedApr,
    minimumOnly,
    avalanche,
    snowball,
    hybrid,
    recommended,
    recommendedWhy,
    attackOrder: recommended.order.map((o) => debts.find((d) => d.id === o.id)).filter((d): d is DebtInput => !!d),
    per100: {
      months: Math.max(0, recommended.months - plus.months),
      interest: round2(Math.max(0, recommended.totalInterest - plus.totalInterest)),
    },
    hasAssumedApr: debts.some((d) => d.aprAssumed),
  }
}
