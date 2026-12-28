/**
 * Money — find recurring charges and recurring income in raw transactions.
 *
 * A "stream" is one repeating thing: a subscription, a bill, a loan payment,
 * a paycheck. One merchant can hold several streams (two Apple subscriptions
 * at different prices), so amounts are clustered before cadence is tested.
 */

import { SERVICE_FAMILIES, catClass } from './categories'
import type { CategoryId, Rule, Txn, Verdict } from './types'
import { addDays, daysBetween, median, round2, titleCase } from './util'

export type Cadence = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'quarterly' | 'annual'

export interface Stream {
  id: string
  merchantKey: string
  label: string
  category: CategoryId
  direction: 'out' | 'in'
  kind: 'subscription' | 'bill' | 'loan' | 'income'
  cadence: Cadence
  perYear: number
  /** Typical single charge, always positive. */
  amount: number
  monthly: number
  annual: number
  fixed: boolean
  count: number
  firstDate: string
  lastDate: string
  nextDate: string
  active: boolean
  priceChange: { from: number; to: number; date: string } | null
  verdict: Verdict | null
  family: string | null
  txnIds: string[]
}

const PER_YEAR: Record<Cadence, number> = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12, quarterly: 4, annual: 1 }
const GAP_DAYS: Record<Cadence, number> = { weekly: 7, biweekly: 14, semimonthly: 15, monthly: 30, quarterly: 91, annual: 365 }

function cadenceOf(gaps: number[]): Cadence | null {
  if (!gaps.length) return null
  const m = median(gaps)
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
  let c: Cadence | null = null
  let tol = 0
  if (m >= 5 && m <= 9) { c = 'weekly'; tol = 2 }
  else if (m >= 12 && m <= 17) { c = mean < 14.6 ? 'biweekly' : 'semimonthly'; tol = 3 }
  else if (m >= 26 && m <= 35) { c = 'monthly'; tol = 5 }
  else if (m >= 83 && m <= 99) { c = 'quarterly'; tol = 9 }
  else if (m >= 350 && m <= 380) { c = 'annual'; tol = 15 }
  if (!c) return null
  const ok = gaps.filter((g) => Math.abs(g - m) <= tol).length
  return ok / gaps.length >= 0.7 ? c : null
}

function minCount(c: Cadence): number {
  return c === 'annual' ? 2 : 3
}

function clusterByAmount(txns: Txn[]): Txn[][] {
  const sorted = [...txns].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount))
  const out: Txn[][] = []
  let cur: Txn[] = []
  for (const t of sorted) {
    if (!cur.length) { cur = [t]; continue }
    const ref = median(cur.map((x) => Math.abs(x.amount)))
    // Real subscriptions repeat to the cent. A loose tolerance turns two similar
    // grocery runs into a "subscription"; price rises are rejoined separately below.
    const tol = Math.max(0.75, ref * 0.01)
    if (Math.abs(Math.abs(t.amount) - ref) <= tol) cur.push(t)
    else { out.push(cur); cur = [t] }
  }
  if (cur.length) out.push(cur)
  return out
}

/**
 * A subscription that raised its price shows up as two amount clusters, one
 * ending where the other begins. Join them back into one stream so the charge
 * keeps its history and the increase is visible.
 */
function mergePriceSteps(clusters: Txn[][]): Txn[][] {
  const out = clusters.map((c) => [...c])
  let merged = true
  while (merged) {
    merged = false
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length && !merged; j++) {
        const a = out[i], b = out[j]
        const ma = median(a.map((t) => Math.abs(t.amount)))
        const mb = median(b.map((t) => Math.abs(t.amount)))
        if (Math.max(ma, mb) / Math.max(Math.min(ma, mb), 0.01) > 1.5) continue
        const aLast = a.reduce((m, t) => (t.date > m ? t.date : m), '')
        const aFirst = a.reduce((m, t) => (t.date < m ? t.date : m), '9999')
        const bLast = b.reduce((m, t) => (t.date > m ? t.date : m), '')
        const bFirst = b.reduce((m, t) => (t.date < m ? t.date : m), '9999')
        if (!(aLast < bFirst || bLast < aFirst)) continue // overlapping in time: two separate things
        const union = [...a, ...b]
        if (union.length >= 3 && cadenceOf(gapsOf(union))) {
          out[i] = union
          out.splice(j, 1)
          merged = true
        }
      }
    }
  }
  return out
}

/**
 * Guard against coincidence. At a store you visit fifty times, three receipts
 * will land near the same total a week apart by chance. A real fixed charge
 * either repeats to the cent (allowing a couple of price steps), or it is most
 * of what that merchant ever charges you.
 */
function looksFixed(cluster: Txn[]): boolean {
  // Read the prices in date order and count how often the price changed.
  // A subscription changes price rarely; random receipts change every time.
  const seq = [...cluster].sort((a, b) => a.date.localeCompare(b.date)).map((t) => Math.abs(t.amount))
  let changes = 0
  for (let i = 1; i < seq.length; i++) if (Math.abs(seq[i] - seq[i - 1]) > 0.05) changes++
  return changes <= (seq.length <= 4 ? 1 : 2)
}

/** Amounts all close to their median: a charge that drifts a little (tax, usage) but is one thing. */
function nearlyConstant(txns: Txn[]): boolean {
  const xs = txns.map((t) => Math.abs(t.amount))
  const m = median(xs)
  return m > 0 && xs.every((x) => Math.abs(x - m) <= m * 0.1)
}

function familyOf(key: string, name: string): string | null {
  const hay = `${key} ${name.toLowerCase()}`
  for (const f of SERVICE_FAMILIES) if (f.re.test(hay)) return f.family
  return null
}

function build(txns: Txn[], cadence: Cadence, fixed: boolean, asOf: string, rule: Rule | undefined): Stream {
  const byDate = [...txns].sort((a, b) => a.date.localeCompare(b.date))
  const first = byDate[0]
  const last = byDate[byDate.length - 1]
  const amounts = byDate.map((t) => Math.abs(t.amount))
  // Fixed charges: the current price is the last one. Variable bills: the typical one.
  const amount = round2(fixed ? amounts[amounts.length - 1] : median(amounts.slice(-6)))
  const perYear = PER_YEAR[cadence]
  const direction = last.amount < 0 ? 'in' : 'out'
  const category = last.category
  const cls = catClass(category)
  const monthly = round2((amount * perYear) / 12)

  let kind: Stream['kind']
  if (direction === 'in') kind = 'income'
  else if (category === 'loan_payment') kind = 'loan'
  else if (cls === 'fixed' || category === 'kids_education' || category === 'taxes') kind = 'bill'
  else if (category === 'subscriptions' || category === 'fitness' || category === 'entertainment' || monthly <= 150) kind = 'subscription'
  else kind = 'bill'

  // A price change is the most recent step up: the run of charges at today's
  // price, and whatever was charged just before that run began.
  let priceChange: Stream['priceChange'] = null
  if (fixed && direction === 'out' && amounts.length >= 3) {
    const cur = amounts[amounts.length - 1]
    let idx = amounts.length - 1
    while (idx > 0 && Math.abs(amounts[idx - 1] - cur) < 0.011) idx--
    if (idx > 0) {
      const from = amounts[idx - 1]
      if (cur > from * 1.03 && cur - from >= 1) priceChange = { from: round2(from), to: round2(cur), date: byDate[idx].date }
    }
  }

  const gap = GAP_DAYS[cadence]
  const active = daysBetween(last.date, asOf) <= gap * 1.6 + 5
  return {
    id: `${first.merchantKey}|${direction}|${Math.round(amount)}|${cadence}`,
    merchantKey: first.merchantKey,
    label: rule?.label || last.merchant || titleCase(first.merchantKey),
    category,
    direction,
    kind,
    cadence,
    perYear,
    amount,
    monthly,
    annual: round2(amount * perYear),
    fixed,
    count: byDate.length,
    firstDate: first.date,
    lastDate: last.date,
    nextDate: addDays(last.date, gap),
    active: active && rule?.verdict !== 'cancelled',
    priceChange,
    verdict: rule?.verdict ?? null,
    family: direction === 'out' ? familyOf(first.merchantKey, last.name) : null,
    txnIds: byDate.map((t) => t.id),
  }
}

function gapsOf(txns: Txn[]): number[] {
  const d = txns.map((t) => t.date).sort()
  const g: number[] = []
  for (let i = 1; i < d.length; i++) {
    const x = daysBetween(d[i - 1], d[i])
    if (x > 0) g.push(x) // same-day repeats are not a cadence signal
  }
  return g
}

export function detectStreams(transactions: Txn[], rules: Rule[], asOf: string): Stream[] {
  const ruleBy = new Map(rules.map((r) => [r.merchantKey, r]))
  const groups = new Map<string, Txn[]>()
  for (const t of transactions) {
    if (t.pending) continue
    if (t.category === 'transfer' || t.category === 'cc_payment' || t.category === 'savings') continue
    if (t.category === 'interest' || t.category === 'fees' || t.category === 'cash') continue // costs, not commitments
    if (t.amount < 0 && t.category !== 'income') continue // refunds are not income streams
    const k = `${t.merchantKey}|${t.amount < 0 ? 'in' : 'out'}`
    const g = groups.get(k)
    if (g) g.push(t)
    else groups.set(k, [t])
  }

  const streams: Stream[] = []
  for (const [, g] of groups) {
    if (g.length < 2) continue
    const rule = ruleBy.get(g[0].merchantKey)
    const isIncome = g[0].amount < 0
    const used = new Set<string>()

    if (!isIncome) {
      for (const cluster of mergePriceSteps(clusterByAmount(g))) {
        const c = cadenceOf(gapsOf(cluster))
        if (!c || cluster.length < minCount(c)) continue
        if (!looksFixed(cluster)) continue
        streams.push(build(cluster, c, true, asOf, rule))
        for (const t of cluster) used.add(t.id)
      }
    }

    // Whatever did not form a fixed-price stream may still be a variable bill
    // (electric, water) or a paycheck: regular timing, changing amount.
    const rest = g.filter((t) => !used.has(t.id))
    if (rest.length >= 3) {
      const c = cadenceOf(gapsOf(rest))
      const cls = catClass(rest[0].category)
      const billLike = isIncome || cls === 'fixed' || cls === 'debt' || rest[0].category === 'kids_education'
      if (c && rest.length >= minCount(c) && (billLike || nearlyConstant(rest))) streams.push(build(rest, c, false, asOf, rule))
    }
  }
  // Something that showed up three times and stopped is history, not a commitment.
  return streams.filter((s) => s.active || s.count >= 4).sort((a, b) => b.annual - a.annual)
}

export const activeOut = (s: Stream[]) => s.filter((x) => x.active && x.direction === 'out')
export const subscriptions = (s: Stream[]) => activeOut(s).filter((x) => x.kind === 'subscription')
export const bills = (s: Stream[]) => activeOut(s).filter((x) => x.kind === 'bill' || x.kind === 'loan')
export const incomeStreams = (s: Stream[]) => s.filter((x) => x.active && x.direction === 'in')
