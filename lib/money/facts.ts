/**
 * Money — the fact sheet the AI audit reads.
 *
 * Everything in it was computed by the engines; the AI's job is to interpret,
 * prioritize and explain, never to do the arithmetic. It carries no email, no
 * internal ids and no account numbers (only the bank's nickname and last four
 * digits). Merchant text is passed as the bank wrote it, with two exceptions
 * applied to every string on the way out: the other person's name is dropped
 * from person-to-person payments, and any words listed in MONEY_REDACT
 * (comma-separated, e.g. the owner's first and last name) are removed.
 */

import type { Analysis } from './analyze'
import { catLabel } from './categories'
import type { PayoffResult } from './debt'
import { bills, incomeStreams, subscriptions } from './recurring'
import type { CategoryId, Snapshot } from './types'
import { addDays } from './util'

const label = (c: string) => catLabel(c as CategoryId)

function strategy(r: PayoffResult) {
  return {
    reachesZero: r.feasible,
    months: r.months,
    debtFreeDate: r.feasible ? r.debtFreeDate : null,
    totalInterest: r.totalInterest,
    payoffOrder: r.order.map((o) => ({ debt: o.name, paidOffIn: o.date })),
  }
}

// "Venmo J Hartman", "ZELLE PAYMENT TO JANE DOE": keep the service, drop the person.
const P2P = /\b(Zelle|ZELLE|Venmo|VENMO|Cash App|CASH APP|Apple Cash|APPLE CASH)\b(?:\s+(?:to|from))?(?:\s+[A-Z][A-Za-z.'*-]*){1,4}/g
const SERVICE: Record<string, string> = { zelle: 'Zelle', venmo: 'Venmo', 'cash app': 'Cash App', 'apple cash': 'Apple Cash' }

function redactTerms(): RegExp | null {
  const words = (process.env.MONEY_REDACT ?? '').split(',').map((w) => w.trim()).filter((w) => w.length >= 3)
  if (!words.length) return null
  return new RegExp(`\\b(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi')
}

function scrub<T>(value: T, terms: RegExp | null): T {
  if (typeof value === 'string') {
    let s = value.replace(P2P, (_, service: string) => `${SERVICE[service.toLowerCase()]} payment`)
    if (terms) s = s.replace(terms, '[name]')
    return s as T
  }
  if (Array.isArray(value)) return value.map((x) => scrub(x, terms)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, scrub(x, terms)])) as T
  }
  return value
}

export function buildFacts(a: Analysis, snap: Snapshot) {
  return scrub(rawFacts(a, snap), redactTerms())
}

function rawFacts(a: Analysis, snap: Snapshot) {
  const acct = new Map(snap.accounts.map((x) => [x.id, x]))
  const txn = new Map(snap.transactions.map((t) => [t.id, t]))
  const weekAgo = addDays(a.asOf, -7)
  const monthAgo = addDays(a.asOf, -30)
  const at = (d: string) => [...snap.history].reverse().find((h) => h.date <= d) ?? null
  const lastAudit = snap.audits.find((x) => x.status === 'ok' && x.report)
  const rec = a.debtPlan.recommended

  return {
    asOf: a.asOf,
    fullMonthsOfHistory: a.cashflow.basis,
    owner: {
      statedGoal: snap.profile.goals,
      occupation: snap.profile.occupation || null,
      notes: snap.profile.notes || null,
      employerMatchPct: snap.profile.employerMatchPct,
      retirementContributionPct: snap.profile.retirementContribPct,
    },
    position: {
      cash: a.cash,
      invested: a.invested,
      cardDebt: a.cardDebt,
      otherLoans: a.loanDebt,
      netWorth: a.netWorth,
      cardUtilization: a.utilization,
      cardDebtAWeekAgo: at(weekAgo)?.debt ?? null,
      cardDebt30DaysAgo: at(monthAgo)?.debt ?? null,
      highestCardDebtOnRecord: a.peakCardDebt,
    },
    accounts: snap.accounts.filter((x) => !x.hidden).map((x) => ({
      name: x.name,
      institution: x.institution,
      kind: x.subtype ?? x.type,
      balance: x.balance,
      limit: x.creditLimit,
      apr: x.apr,
      aprKnown: x.apr != null,
      minimumPayment: x.minPayment,
      dueDate: x.dueDate,
      promoApr: x.promoApr,
      promoEnds: x.promoEnds,
    })),
    monthlyAverages: {
      basis: 'last 3 full months',
      income: a.cashflow.avg.income,
      spending: a.cashflow.avg.spend,
      livingCosts: a.cashflow.avg.coreSpend,
      leftOver: a.cashflow.avg.net,
      interestPaid: a.cashflow.avg.interest,
      feesPaid: a.cashflow.avg.fees,
      savingsRate: a.cashflow.savingsRate,
      byCategory: Object.entries(a.cashflow.avg.byCategory)
        .filter(([, v]) => Math.abs(v ?? 0) >= 1)
        .sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0))
        .map(([c, v]) => ({ category: label(c), monthly: v })),
    },
    months: a.cashflow.months.slice(-7).map((m) => ({ month: m.month, income: m.income, spending: m.spend, leftOver: m.net, partial: m.partial })),
    thisWeek: {
      from: a.week.start,
      to: a.week.end,
      spent: a.week.spend,
      spentWeekBefore: a.week.prevSpend,
      income: a.week.income,
      transactions: a.week.count,
      topCategories: a.week.topCategories.map((c) => ({ category: label(c.category), amount: c.amount })),
      largest: a.week.largest.map((l) => ({ ...l, category: label(l.category) })),
    },
    income: incomeStreams(a.streams).map((s) => ({ source: s.label, cadence: s.cadence, typical: s.amount, monthly: s.monthly })),
    subscriptions: subscriptions(a.streams).map((s) => ({
      name: s.label, monthly: s.monthly, annual: s.annual, since: s.firstDate, ownerVerdict: s.verdict,
      priceIncrease: s.priceChange ? { from: s.priceChange.from, to: s.priceChange.to, on: s.priceChange.date } : null,
    })),
    bills: bills(a.streams).map((s) => ({ name: s.label, category: label(s.category), monthly: s.monthly, fixedAmount: s.fixed })),
    lifestyleCreep: a.cashflow.creep.map((c) => ({ category: c.label, monthlyBefore: c.before, monthlyNow: c.after })),
    leaks: {
      totalAnnualCost: a.leaks.totalAnnualCost,
      totalAnnualSaving: a.leaks.totalAnnualSaving,
      painlessAnnualSaving: a.leaks.easyAnnualSaving,
      rankedByAnnualSaving: a.leaks.leaks.slice(0, 25).map((l) => ({
        title: l.title, detail: l.detail, annualCost: l.annualCost, annualSaving: l.annualSaving,
        lifestyleImpact: l.impact, fix: l.action, confidence: l.confidence, ownerVerdict: l.verdict,
      })),
    },
    monthlyPlan: {
      income: a.plan.income,
      lines: a.plan.lines.map((l) => ({ line: l.label, group: l.group, now: l.now, target: l.target, note: l.note })),
      freedUpByTrims: a.plan.freedUp,
      extraToDebtAtTodaysHabits: a.plan.extraDebtNow,
      extraToDebtInPlan: a.plan.extraDebt,
      cashBuffer: { have: a.plan.bufferNow, target: a.plan.bufferTarget },
      spendingExceedsIncome: a.plan.shortfall,
      automate: a.plan.automate,
    },
    debt: {
      debts: a.debtPlan.debts.map((d) => ({
        name: d.name, balance: d.balance, apr: d.apr, aprIsAssumed: d.aprAssumed,
        minimum: d.minPayment, promoApr: d.promoApr, promoEnds: d.promoEnds,
      })),
      totalMinimums: a.debtPlan.minimums,
      interestPerYearAtTodaysBalances: a.debtPlan.annualInterest,
      averageApr: a.debtPlan.weightedApr,
      monthlyPaymentInPlan: a.debtPlan.monthlyBudget,
      recommended: { ...strategy(rec), reasoning: a.debtPlan.recommendedWhy },
      highestRateFirst: strategy(a.debtPlan.avalanche),
      smallestBalanceFirst: strategy(a.debtPlan.snowball),
      minimumsOnly: strategy(a.debtPlan.minimumOnly),
      atTodaysHabitsWithoutTrims: strategy(a.debtPlanNow.recommended),
      eachExtra100AMonth: { monthsSooner: a.debtPlan.per100.months, interestSaved: a.debtPlan.per100.interest },
    },
    roadmap: a.roadmap.stages.map((s) => ({ stage: s.title, status: s.status, metric: s.metric, eta: s.eta })),
    afterDebt: { freedMonthly: a.roadmap.freedMonthly, tenYearRange: a.roadmap.tenYear },
    waitingOnOwner: a.openReviews.map((r) => ({ question: r.question, detail: r.detail })),
    ownerAnswers: snap.reviews
      .filter((r) => r.status === 'answered' && r.answer)
      .slice(0, 20)
      .map((r) => ({ about: txn.get(r.txnId)?.merchant ?? null, question: r.question, answer: r.answer })),
    lastReport: lastAudit?.report
      ? { date: lastAudit.periodEnd, headline: lastAudit.report.headline, actionsYouAskedFor: lastAudit.report.actions.map((x) => x.title) }
      : null,
    recentTransactions: snap.transactions
      .filter((t) => t.date > weekAgo && t.date <= a.asOf && !t.pending)
      .slice(0, 150)
      .map((t) => ({ date: t.date, merchant: t.merchant, amount: t.amount, category: label(t.category), account: acct.get(t.accountId)?.name ?? null, note: t.note })),
  }
}

export type Facts = ReturnType<typeof buildFacts>
