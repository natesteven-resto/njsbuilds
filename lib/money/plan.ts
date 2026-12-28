/**
 * Money — the monthly plan: every dollar of income gets a job.
 *
 * Income − bills − essentials − trimmed lifestyle − debt minimums = what is
 * left. That remainder is split between a cash buffer (until it is full) and
 * extra debt payments. The extra-debt number here is what the payoff plan uses.
 */

import { CATEGORIES, catLabel } from './categories'
import type { Cashflow } from './cashflow'
import type { DebtInput } from './debt'
import type { Leak, LeakReport } from './leaks'
import type { Stream } from './recurring'
import type { Account, CategoryId, Profile } from './types'
import { round2, usd } from './util'

export type PlanGroup = 'fixed' | 'essential' | 'lifestyle' | 'loans' | 'card_minimums' | 'buffer' | 'extra_debt' | 'unassigned'

export interface PlanLine {
  id: string
  label: string
  group: PlanGroup
  /** What you spend on it now, per month. */
  now: number
  /** What the plan gives it, per month. */
  target: number
  note: string | null
  category: CategoryId | null
}

export interface Automation {
  title: string
  detail: string
}

export interface Payday {
  label: string
  cadence: string
  amount: number
  perYear: number
  nextDate: string
}

export interface Plan {
  income: number
  lines: PlanLine[]
  groupTotals: Record<PlanGroup, { now: number; target: number }>
  /** Monthly dollars the trims free up. */
  freedUp: number
  /** Extra debt payment at today's habits, before any trims. */
  extraDebtNow: number
  /** Extra debt payment the plan assigns. This drives the payoff dates. */
  extraDebt: number
  bufferTarget: number
  bufferNow: number
  bufferMonthly: number
  /** Income minus everything assigned. Negative means spending exceeds income. */
  unassigned: number
  shortfall: boolean
  cut: { label: string; monthly: number; action: string }[]
  keep: { label: string; monthly: number }[]
  automate: Automation[]
  paydays: Payday[]
}

/** Leaks whose suggested saving the plan assumes you take. */
function applied(l: Leak): boolean {
  if (l.kind === 'interest' || l.kind === 'idle_cash') return false // handled by the payoff plan itself
  if (l.kind === 'bill_shop') return false // too uncertain to budget on
  if (l.kind === 'subscription') return l.verdict === 'cut'
  return true
}

/**
 * Add the "send the extra on payday" automation. It names the card the payoff
 * plan attacks, which is only known after the payoff plan has been computed
 * from this plan's extra payment, so it is added as a second step.
 */
export function addPaydayAutomation(plan: Plan, attackOrder: DebtInput[]): Plan {
  if (plan.extraDebt <= 0 || !attackOrder.length) return plan
  const first = attackOrder[0]
  const next = attackOrder[1]
  // A balance smaller than one month's extra is a one-time cleanup, not the standing target.
  const quick = next && first.balance <= plan.extraDebt
  const target = quick ? next : first
  const pd = [...plan.paydays].sort((a, b) => b.amount * b.perYear - a.amount * a.perYear)[0]
  const per = pd ? round2((plan.extraDebt * 12) / pd.perYear) : plan.extraDebt
  const item: Automation = {
    title: pd ? `Every payday: ${usd(per)} to ${target.name}` : `Monthly: ${usd(plan.extraDebt)} to ${target.name}`,
    detail:
      (quick ? `First pay off ${first.name} (${usd(first.balance)}) in one payment. Then ` : '') +
      (pd
        ? `${quick ? 's' : 'S'}chedule it for the day after your ${pd.cadence} paycheck lands, so the money leaves before it can be spent. That is ${usd(plan.extraDebt)} a month.`
        : `${quick ? 's' : 'S'}chedule it for the day after payday so the money leaves before it can be spent.`),
  }
  const automate = [...plan.automate]
  automate.splice(Math.min(1, automate.length), 0, item)
  return { ...plan, automate }
}

export function defaultBuffer(coreSpend: number): number {
  return Math.max(1000, Math.min(5000, Math.round((coreSpend * 0.5) / 500) * 500))
}

export interface PlanInput {
  accounts: Account[]
  cashflow: Cashflow
  streams: Stream[]
  leaks: LeakReport
  cardDebts: DebtInput[]
  loanDebts: DebtInput[]
  profile: Profile
}

export function buildPlan(inp: PlanInput): Plan {
  const { accounts, cashflow, streams, leaks, cardDebts, profile } = inp
  const avg = cashflow.avg
  const income = avg.income

  // Monthly saving the plan takes, per category.
  const trim = new Map<CategoryId, number>()
  const cut: Plan['cut'] = []
  for (const l of leaks.leaks) {
    if (!applied(l)) continue
    const m = round2(l.annualSaving / 12)
    if (l.category) trim.set(l.category, (trim.get(l.category) ?? 0) + m)
    cut.push({ label: l.title, monthly: m, action: l.action })
  }

  const lines: PlanLine[] = []
  for (const c of CATEGORIES) {
    const now = avg.byCategory[c.id] ?? 0
    if (now <= 0.5) continue
    if (c.cls === 'income' || c.cls === 'transfer' || c.cls === 'saving') continue
    if (c.id === 'interest') continue // paid through the card payments below, never a line of its own
    const t = Math.min(now, trim.get(c.id) ?? 0)
    const group: PlanGroup = c.cls === 'debt' ? 'loans' : c.cls === 'leak' ? 'lifestyle' : (c.cls as PlanGroup)
    lines.push({
      id: c.id,
      label: catLabel(c.id),
      group,
      now: round2(now),
      target: round2(now - t),
      note: t > 0.5 ? `trim ${usd(t)}` : null,
      category: c.id,
    })
  }

  const cardMin = round2(cardDebts.reduce((a, d) => a + d.minPayment, 0))
  if (cardMin > 0) {
    lines.push({ id: 'card_minimums', label: 'Card minimum payments', group: 'card_minimums', now: cardMin, target: cardMin, note: `${cardDebts.length} cards`, category: null })
  }

  const spendNow = round2(lines.reduce((a, l) => a + l.now, 0))
  const spendTarget = round2(lines.reduce((a, l) => a + l.target, 0))
  const leftNow = round2(income - spendNow)
  const left = round2(income - spendTarget)

  const bufferNow = round2(accounts.filter((a) => a.type === 'depository' && !a.hidden).reduce((a, x) => a + x.balance, 0))
  const bufferTarget = profile.bufferTarget ?? defaultBuffer(avg.coreSpend)
  const gap = Math.max(0, bufferTarget - bufferNow)
  // While the buffer is short it gets a quarter of what is left; debt still gets most.
  const bufferMonthly = left > 0 && gap > 0 ? round2(Math.min(gap, Math.floor((left * 0.25) / 25) * 25)) : 0

  const auto = Math.max(0, Math.floor((left - bufferMonthly) / 25) * 25)
  const hasDebt = cardDebts.length > 0
  const extraDebt = hasDebt ? (profile.extraDebtMonthly != null ? Math.max(0, profile.extraDebtMonthly) : auto) : 0
  const extraDebtNow = hasDebt ? Math.max(0, Math.floor(leftNow / 25) * 25) : 0
  const unassigned = round2(left - bufferMonthly - extraDebt)

  if (bufferMonthly > 0) lines.push({ id: 'buffer', label: 'Cash buffer', group: 'buffer', now: 0, target: bufferMonthly, note: `${usd(gap)} to go`, category: null })
  if (extraDebt > 0) lines.push({ id: 'extra_debt', label: 'Extra to debt', group: 'extra_debt', now: extraDebtNow, target: extraDebt, note: 'goes to the target card', category: null })
  if (Math.abs(unassigned) >= 1) lines.push({ id: 'unassigned', label: unassigned > 0 ? 'Not yet assigned' : 'Over income', group: 'unassigned', now: 0, target: unassigned, note: null, category: null })

  const groups: PlanGroup[] = ['fixed', 'essential', 'lifestyle', 'loans', 'card_minimums', 'buffer', 'extra_debt', 'unassigned']
  const groupTotals = Object.fromEntries(groups.map((g) => [g, { now: 0, target: 0 }])) as Plan['groupTotals']
  for (const l of lines) {
    groupTotals[l.group].now = round2(groupTotals[l.group].now + l.now)
    groupTotals[l.group].target = round2(groupTotals[l.group].target + l.target)
  }

  const paydays: Payday[] = streams
    .filter((s) => s.active && s.direction === 'in')
    .map((s) => ({ label: s.label, cadence: s.cadence, amount: s.amount, perYear: s.perYear, nextDate: s.nextDate }))

  const automate: Automation[] = []
  if (cardDebts.length) {
    automate.push({
      title: `Autopay the minimum on all ${cardDebts.length} cards`,
      detail: `${usd(cardMin)} a month in total. This makes a late fee or a penalty rate impossible, whatever else happens that month.`,
    })
  }
  if (bufferMonthly > 0) {
    automate.push({
      title: `Monthly: ${usd(bufferMonthly)} to savings`,
      detail: `Until the buffer reaches ${usd(bufferTarget)}. It keeps a surprise bill from going back on a card.`,
    })
  }
  const bills = streams.filter((s) => s.active && s.direction === 'out' && (s.kind === 'bill' || s.kind === 'loan'))
  if (bills.length) {
    automate.push({
      title: `Autopay your ${bills.length} fixed bills from checking`,
      detail: `${usd(bills.reduce((a, s) => a + s.monthly, 0))} a month that never needs a decision. Paying from checking, not a card, keeps them out of the balances.`,
    })
  }

  const keep = streams
    .filter((s) => s.active && s.direction === 'out' && s.kind === 'subscription' && s.verdict === 'keep')
    .map((s) => ({ label: s.label, monthly: s.monthly }))

  return {
    income: round2(income),
    lines,
    groupTotals,
    freedUp: round2(spendNow - spendTarget),
    extraDebtNow,
    extraDebt,
    bufferTarget,
    bufferNow,
    bufferMonthly,
    unassigned,
    shortfall: left < 0,
    cut: cut.sort((a, b) => b.monthly - a.monthly),
    keep,
    automate,
    paydays,
  }
}
