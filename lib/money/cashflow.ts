/** Money — month-by-month cash flow and the averages every other engine plans from. */

import { CATEGORIES, catClass, catLabel } from './categories'
import type { CategoryClass, CategoryId, Txn } from './types'
import { addMonths, daysBetween, monthKey, monthStart, round2 } from './util'

export interface MonthFlow {
  month: string
  income: number
  /** All spending, including loan payments, interest and fees. Card payments and transfers are never spending. */
  spend: number
  saved: number
  net: number
  byCategory: Partial<Record<CategoryId, number>>
  byClass: Record<CategoryClass, number>
  /** True for the month in progress and for a first month the feed only partly covers. */
  partial: boolean
}

export interface Averages {
  income: number
  spend: number
  net: number
  saved: number
  /** Living costs: spend minus card interest and installment-loan payments. */
  coreSpend: number
  interest: number
  fees: number
  loanPayments: number
  byCategory: Partial<Record<CategoryId, number>>
  byClass: Record<CategoryClass, number>
}

export interface Trend {
  category: CategoryId
  label: string
  before: number
  after: number
  delta: number
}

export interface Cashflow {
  months: MonthFlow[]
  /** How many full months the averages are built from (0 when there is not one full month yet). */
  basis: number
  avg: Averages
  /** Lifestyle categories growing month over month: the last 3 full months vs the 3 before. */
  creep: Trend[]
  savingsRate: number
}

const ZERO_CLASS = (): Record<CategoryClass, number> => ({
  income: 0, fixed: 0, essential: 0, lifestyle: 0, debt: 0, leak: 0, saving: 0, transfer: 0,
})

function emptyMonth(month: string): MonthFlow {
  return { month, income: 0, spend: 0, saved: 0, net: 0, byCategory: {}, byClass: ZERO_CLASS(), partial: false }
}

function averageOf(ms: MonthFlow[]): Averages {
  const n = Math.max(ms.length, 1)
  const byCategory: Partial<Record<CategoryId, number>> = {}
  const byClass = ZERO_CLASS()
  let income = 0, spend = 0, saved = 0
  for (const m of ms) {
    income += m.income; spend += m.spend; saved += m.saved
    for (const [k, v] of Object.entries(m.byCategory)) byCategory[k as CategoryId] = (byCategory[k as CategoryId] ?? 0) + (v ?? 0)
    for (const k of Object.keys(byClass) as CategoryClass[]) byClass[k] += m.byClass[k]
  }
  for (const k of Object.keys(byCategory) as CategoryId[]) byCategory[k] = round2((byCategory[k] ?? 0) / n)
  for (const k of Object.keys(byClass) as CategoryClass[]) byClass[k] = round2(byClass[k] / n)
  const interest = byCategory.interest ?? 0
  const loanPayments = byCategory.loan_payment ?? 0
  const s = round2(spend / n)
  return {
    income: round2(income / n),
    spend: s,
    net: round2((income - spend) / n),
    saved: round2(saved / n),
    coreSpend: round2(s - interest - loanPayments),
    interest,
    fees: byCategory.fees ?? 0,
    loanPayments,
    byCategory,
    byClass,
  }
}

export function computeCashflow(transactions: Txn[], asOf: string): Cashflow {
  const txns = transactions.filter((t) => !t.pending && t.date <= asOf)
  const by = new Map<string, MonthFlow>()
  let first = asOf
  for (const t of txns) {
    if (t.date < first) first = t.date
    const k = monthKey(t.date)
    let m = by.get(k)
    if (!m) { m = emptyMonth(k); by.set(k, m) }
    const cls = catClass(t.category)
    if (cls === 'transfer') continue
    if (cls === 'income') {
      m.income += -t.amount
      m.byClass.income += -t.amount
    } else if (cls === 'saving') {
      m.saved += t.amount
      m.byClass.saving += t.amount
    } else {
      // Refunds arrive as negative amounts in a spending category and net it down.
      m.spend += t.amount
      m.byCategory[t.category] = (m.byCategory[t.category] ?? 0) + t.amount
      m.byClass[cls] += t.amount
    }
  }

  // Fill gaps so charts have a continuous axis.
  const months: MonthFlow[] = []
  if (txns.length) {
    for (let d = monthStart(first); d <= asOf; d = addMonths(d, 1)) {
      const k = monthKey(d)
      months.push(by.get(k) ?? emptyMonth(k))
    }
  }
  const curKey = monthKey(asOf)
  for (const m of months) {
    m.income = round2(m.income); m.spend = round2(m.spend); m.saved = round2(m.saved)
    m.net = round2(m.income - m.spend)
    for (const k of Object.keys(m.byCategory) as CategoryId[]) m.byCategory[k] = round2(m.byCategory[k] ?? 0)
    if (m.month === curKey) m.partial = true
  }
  // The first month is partial when the feed starts more than a few days in.
  if (months.length && daysBetween(monthStart(first), first) > 4) months[0].partial = true

  const full = months.filter((m) => !m.partial)
  const recent = full.slice(-3)
  // With no full month yet, plan from whatever exists rather than from zeros.
  const basisMonths = recent.length ? recent : months.slice(-1)
  const avg = averageOf(basisMonths)

  const creep: Trend[] = []
  if (full.length >= 6) {
    const after = averageOf(full.slice(-3))
    const before = averageOf(full.slice(-6, -3))
    for (const c of CATEGORIES) {
      if (c.cls !== 'lifestyle') continue
      const a = after.byCategory[c.id] ?? 0
      const b = before.byCategory[c.id] ?? 0
      const delta = round2(a - b)
      if (delta >= 75 && a >= b * 1.15) creep.push({ category: c.id, label: catLabel(c.id), before: b, after: a, delta })
    }
    creep.sort((x, y) => y.delta - x.delta)
  }

  return {
    months,
    basis: recent.length,
    avg,
    creep,
    savingsRate: avg.income > 0 ? round2(avg.net / avg.income) : 0,
  }
}
