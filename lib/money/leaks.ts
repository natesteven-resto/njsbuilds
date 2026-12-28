/**
 * Money — find the leaks and rank them.
 *
 * Every leak carries two numbers: what it costs a year today, and what a
 * realistic fix would save a year. No leak is counted twice: subscriptions are
 * listed one by one, category leaks (restaurants, delivery) cover everything
 * else in that category.
 */

import { SERVICE_FAMILIES, catLabel } from './categories'
import type { Cashflow } from './cashflow'
import { type DebtInput, aprOn, rankApr } from './debt'
import type { Stream } from './recurring'
import type { Account, CategoryId, Txn, Verdict } from './types'
import { addMonths, round2, usd } from './util'

export type LeakKind =
  | 'interest' | 'subscription' | 'fees' | 'delivery' | 'dining' | 'coffee' | 'shopping'
  | 'cash' | 'creep' | 'price_increase' | 'idle_cash' | 'bill_shop'

/** How much the fix changes daily life. */
export type Impact = 'none' | 'low' | 'medium' | 'high'

export interface Leak {
  id: string
  kind: LeakKind
  title: string
  detail: string
  annualCost: number
  annualSaving: number
  impact: Impact
  action: string
  confidence: 'high' | 'medium' | 'low'
  /** Category whose monthly target this fix lowers, when it maps to one. */
  category: CategoryId | null
  merchantKey: string | null
  streamId: string | null
  verdict: Verdict | null
  overlap: string | null
}

export interface LeakReport {
  /** Ranked by yearly saving, biggest first. */
  leaks: Leak[]
  /** Ranked by saving weighted by how painless the fix is. */
  bestFirst: Leak[]
  totalAnnualCost: number
  totalAnnualSaving: number
  /** Savings from fixes that barely touch lifestyle (impact none or low). */
  easyAnnualSaving: number
}

const EASE: Record<Impact, number> = { none: 1, low: 0.85, medium: 0.5, high: 0.25 }

export interface LeakInput {
  accounts: Account[]
  transactions: Txn[]
  cashflow: Cashflow
  streams: Stream[]
  cardDebts: DebtInput[]
  bufferTarget: number
  asOf: string
}

export function findLeaks(inp: LeakInput): LeakReport {
  const { accounts, transactions, cashflow, streams, cardDebts, bufferTarget, asOf } = inp
  const leaks: Leak[] = []
  const avg = cashflow.avg
  const base = { category: null, merchantKey: null, streamId: null, verdict: null, overlap: null } as const

  // 1. Card interest: money that buys nothing.
  const cardDebt = cardDebts.reduce((a, d) => a + d.balance, 0)
  const annualInterest = round2(cardDebts.reduce((a, d) => a + (d.balance * aprOn(d, asOf)) / 100, 0))
  // Most expensive first, by the rate each card really charges (a 0% promo ranks last while it lasts).
  const byCost = [...cardDebts].sort((a, b) => rankApr(b, asOf) - rankApr(a, asOf))
  if (annualInterest >= 12) {
    const worst = byCost[0]
    leaks.push({
      ...base,
      id: 'interest',
      kind: 'interest',
      title: 'Credit card interest',
      detail: `${usd(cardDebt)} of card balances at an average ${round2(cardDebts.reduce((a, d) => a + d.balance * aprOn(d, asOf), 0) / Math.max(cardDebt, 1))}% is costing about ${usd(annualInterest / 12)} every month. The most expensive is ${worst.name} at ${rankApr(worst, asOf)}%.`,
      annualCost: annualInterest,
      annualSaving: annualInterest,
      impact: 'none',
      action: 'Follow the payoff plan. Every dollar of principal you remove stops its interest for good.',
      confidence: cardDebts.some((d) => d.aprAssumed) ? 'medium' : 'high',
    })
  }

  // 2. Subscriptions, one by one, with overlap called out.
  const subs = streams.filter((s) => s.active && s.direction === 'out' && s.kind === 'subscription')
  const famCount = new Map<string, number>()
  for (const s of subs) if (s.family) famCount.set(s.family, (famCount.get(s.family) ?? 0) + 1)
  for (const s of subs) {
    if (s.verdict === 'keep') continue
    const n = s.family ? famCount.get(s.family) ?? 0 : 0
    const famLabel = SERVICE_FAMILIES.find((f) => f.family === s.family)?.label
    const overlap = n >= 2 && famLabel ? `one of ${n} ${famLabel}` : null
    const rise = s.priceChange ? ` It went up from ${usd(s.priceChange.from, { cents: true })} to ${usd(s.priceChange.to, { cents: true })}.` : ''
    leaks.push({
      ...base,
      id: `sub:${s.id}`,
      kind: 'subscription',
      title: s.label,
      detail: `${usd(s.amount, { cents: true })} ${s.cadence}, charged ${s.count} times since ${s.firstDate}.${overlap ? ` You pay for ${n} ${famLabel}.` : ''}${rise}`,
      annualCost: s.annual,
      annualSaving: s.annual,
      impact: 'low',
      action: s.verdict === 'cut' ? 'You marked this to cut. Cancel it and it leaves the plan next month.' : 'Decide: keep or cut. If you would not sign up again today, cut it.',
      confidence: 'high',
      category: s.category,
      merchantKey: s.merchantKey,
      streamId: s.id,
      verdict: s.verdict,
      overlap,
    })
  }

  // 3. Fees.
  const since = addMonths(asOf, -6)
  const feeTx = transactions.filter((t) => t.category === 'fees' && t.amount > 0 && !t.pending && t.date >= since)
  if (feeTx.length) {
    const first = feeTx.reduce((a, t) => (t.date < a ? t.date : a), asOf)
    const span = Math.max(1, Math.min(6, (new Date(asOf).getTime() - new Date(first).getTime()) / (30.44 * 86400000) + 0.5))
    const annual = round2((feeTx.reduce((a, t) => a + t.amount, 0) / span) * 12)
    const top = [...feeTx].sort((a, b) => b.amount - a.amount)[0]
    if (annual >= 20) {
      leaks.push({
        ...base,
        id: 'fees',
        kind: 'fees',
        title: 'Bank and card fees',
        detail: `${feeTx.length} fees in the last ${Math.round(span)} months, the largest ${usd(top.amount, { cents: true })} (${top.name}). Late fees and overdrafts are almost always avoidable.`,
        annualCost: annual,
        annualSaving: round2(annual * 0.9),
        impact: 'none',
        action: 'Put every card on autopay for at least the minimum, and ask the bank to refund the most recent fee. They usually will, once.',
        confidence: 'high',
        category: 'fees',
      })
    }
  }

  // 4. Category habits. Subscriptions are excluded above, so nothing is counted twice.
  const habit = (cat: CategoryId, kind: LeakKind, cut: number, impact: Impact, floor: number, action: string, why: string) => {
    const monthly = avg.byCategory[cat] ?? 0
    if (monthly < floor) return
    const recent = transactions.filter((t) => t.category === cat && t.amount > 0 && t.date >= addMonths(asOf, -3))
    const perMonth = Math.round(recent.length / 3)
    const byMerchant = new Map<string, number>()
    for (const t of recent) byMerchant.set(t.merchant, (byMerchant.get(t.merchant) ?? 0) + t.amount)
    const top = [...byMerchant.entries()].sort((a, b) => b[1] - a[1])[0]
    leaks.push({
      ...base,
      id: `habit:${cat}`,
      kind,
      title: catLabel(cat),
      detail: `${usd(monthly)} a month across about ${perMonth} purchases${top ? `, most of it at ${top[0]}` : ''}. ${why}`,
      annualCost: round2(monthly * 12),
      annualSaving: round2(monthly * 12 * cut),
      impact,
      action,
      confidence: 'medium',
      category: cat,
    })
  }
  habit('delivery', 'delivery', 0.5, 'low', 60, 'Halve it: pick up instead of delivery. Same food, no fees, tip or markup.', 'Delivery adds roughly 30% in fees, markup and tip on top of the food.')
  habit('dining', 'dining', 0.25, 'medium', 250, 'Trim a quarter: one fewer restaurant meal a week covers it.', 'It is the largest flexible line in most budgets.')
  habit('coffee', 'coffee', 0.4, 'low', 50, 'Make it at home on workdays and keep the weekend one.', 'Small, daily and easy to miss.')
  habit('shopping', 'shopping', 0.2, 'medium', 300, 'Add a 48-hour wait before any non-essential order over $50.', 'Frequent small orders add up faster than big ones.')
  habit('cash', 'cash', 0.3, 'low', 150, 'Cash is invisible to this audit. Use a card for what you can so it gets tracked.', 'Cash withdrawals cannot be categorized, so this is a blind spot.')

  // 5. Lifestyle creep in categories not already covered.
  const covered = new Set<CategoryId>(['delivery', 'dining', 'coffee', 'shopping', 'cash', 'subscriptions'])
  for (const c of cashflow.creep) {
    if (covered.has(c.category)) continue
    leaks.push({
      ...base,
      id: `creep:${c.category}`,
      kind: 'creep',
      title: `${c.label} is creeping up`,
      detail: `${usd(c.after)} a month over the last three months, up from ${usd(c.before)} in the three before.`,
      annualCost: round2(c.delta * 12),
      annualSaving: round2(c.delta * 12),
      impact: 'medium',
      action: `Go back to the earlier level of about ${usd(c.before)} a month.`,
      confidence: 'medium',
      category: c.category,
    })
  }

  // 6. Bills that quietly went up.
  for (const s of streams) {
    if (!s.active || s.direction !== 'out' || s.kind !== 'bill' || !s.priceChange) continue
    const delta = round2((s.priceChange.to - s.priceChange.from) * s.perYear)
    if (delta < 24) continue
    leaks.push({
      ...base,
      id: `rise:${s.id}`,
      kind: 'price_increase',
      title: `${s.label} raised its price`,
      detail: `From ${usd(s.priceChange.from, { cents: true })} to ${usd(s.priceChange.to, { cents: true })} around ${s.priceChange.date}.`,
      annualCost: delta,
      annualSaving: delta,
      impact: 'none',
      action: 'Call and ask for the old rate or a current promotion. Mention you are comparing providers.',
      confidence: 'medium',
      category: s.category,
      merchantKey: s.merchantKey,
      streamId: s.id,
    })
  }

  // 7. Bills worth shopping around. Low confidence: we cannot see market rates.
  for (const c of ['insurance', 'phone_internet'] as CategoryId[]) {
    const monthly = avg.byCategory[c] ?? 0
    if (monthly < 120) continue
    leaks.push({
      ...base,
      id: `shop:${c}`,
      kind: 'bill_shop',
      title: `Shop your ${catLabel(c).toLowerCase()}`,
      detail: `${usd(monthly)} a month. Long-time customers usually pay more than new ones for the same thing.`,
      annualCost: round2(monthly * 12),
      annualSaving: round2(monthly * 12 * 0.12),
      impact: 'none',
      action: 'Get two competing quotes once a year. An hour of calls, same coverage.',
      confidence: 'low',
      category: c,
    })
  }

  // 8. Cash sitting idle while card debt charges interest.
  const cash = accounts.filter((a) => a.type === 'depository' && !a.hidden).reduce((a, x) => a + x.balance, 0)
  const excess = Math.floor((cash - bufferTarget) / 100) * 100
  if (excess >= 500 && cardDebt > 0) {
    const worst = byCost[0]
    const use = Math.min(excess, cardDebt)
    // Fill the most expensive card first, then the next, until the spare cash is used.
    let left = use, saved = 0
    const hit: string[] = []
    for (const d of byCost) {
      if (left <= 0) break
      const x = Math.min(left, d.balance)
      saved += (x * rankApr(d, asOf)) / 100
      hit.push(`${usd(x)} to ${d.name}`)
      left -= x
    }
    leaks.push({
      ...base,
      id: 'idle_cash',
      kind: 'idle_cash',
      title: 'Cash earning nothing while cards charge interest',
      detail: `You hold ${usd(cash)} in checking and savings. Above your ${usd(bufferTarget)} buffer, ${usd(use)} could go to cards, starting with ${worst.name} at ${rankApr(worst, asOf)}%.`,
      annualCost: round2(saved),
      annualSaving: round2(saved),
      impact: 'none',
      action: `This week, send ${hit.join(', then ')}. It is a one-time move that stops that interest immediately.`,
      confidence: 'medium',
    })
  }

  leaks.sort((a, b) => b.annualSaving - a.annualSaving)
  const bestFirst = [...leaks].sort((a, b) => b.annualSaving * EASE[b.impact] - a.annualSaving * EASE[a.impact])
  return {
    leaks,
    bestFirst,
    totalAnnualCost: round2(leaks.reduce((a, l) => a + l.annualCost, 0)),
    totalAnnualSaving: round2(leaks.reduce((a, l) => a + l.annualSaving, 0)),
    easyAnnualSaving: round2(leaks.filter((l) => l.impact === 'none' || l.impact === 'low').reduce((a, l) => a + l.annualSaving, 0)),
  }
}
