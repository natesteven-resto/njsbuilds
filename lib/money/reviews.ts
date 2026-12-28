/**
 * Money — "What's this?" questions.
 *
 * After each sync, pick the few recent transactions worth a question and
 * phrase it. An answer becomes a rule for that merchant, so the same thing is
 * never asked twice.
 */

import { catClass } from './categories'
import type { Stream } from './recurring'
import type { Review, ReviewReason, Rule, Txn } from './types'
import { addDays, daysBetween, fmtDay, usd } from './util'

const PRIORITY: ReviewReason[] = ['fee', 'duplicate', 'price_increase', 'new_recurring', 'large', 'new_merchant', 'uncategorized']

export interface ReviewOptions {
  /** Only transactions this recent are asked about. */
  windowDays?: number
  /** Most questions raised in one pass. */
  limit?: number
  /** Dollar size that always earns a question. */
  largeAt?: number
}

export function generateReviews(
  transactions: Txn[],
  streams: Stream[],
  rules: Rule[],
  existing: Review[],
  asOf: string,
  opts: ReviewOptions = {},
): Review[] {
  const windowDays = opts.windowDays ?? 14
  const limit = opts.limit ?? 10
  const largeAt = opts.largeAt ?? 500
  const from = addDays(asOf, -windowDays)

  const asked = new Set(existing.map((r) => r.txnId))
  const quiet = new Set(rules.filter((r) => r.quiet || r.category != null || r.verdict != null).map((r) => r.merchantKey))
  const inStream = new Map<string, Stream>()
  for (const s of streams) for (const id of s.txnIds) inStream.set(id, s)

  const sorted = [...transactions].filter((t) => !t.pending).sort((a, b) => a.date.localeCompare(b.date))
  const firstSeen = new Map<string, string>()
  for (const t of sorted) if (!firstSeen.has(t.merchantKey)) firstSeen.set(t.merchantKey, t.date)
  const historyDays = sorted.length ? daysBetween(sorted[0].date, asOf) : 0

  const found = new Map<string, { t: Txn; reason: ReviewReason; question: string; detail: string }>()
  const propose = (t: Txn, reason: ReviewReason, question: string, detail: string) => {
    const cur = found.get(t.id)
    if (cur && PRIORITY.indexOf(cur.reason) <= PRIORITY.indexOf(reason)) return
    found.set(t.id, { t, reason, question, detail })
  }

  const recent = sorted.filter((t) => t.date >= from && t.date <= asOf && t.amount > 0 && !asked.has(t.id))
  for (const t of recent) {
    const cls = catClass(t.category)
    if (cls === 'transfer' || cls === 'saving' || cls === 'income') continue
    const when = fmtDay(t.date)
    const amt = usd(t.amount, { cents: true })
    const s = inStream.get(t.id)

    if (t.category === 'fees') {
      if (t.amount < 10) continue // small ATM-type fees are covered by the leak report, not worth a question each
      propose(t, 'fee', `You were charged a ${amt} fee. What happened?`, `${t.name} on ${when}. Fees like this are usually avoidable and often refundable if you ask.`)
      continue
    }
    if (quiet.has(t.merchantKey)) continue

    if (s?.priceChange && s.priceChange.date === t.date && s.lastDate === t.date) {
      propose(t, 'price_increase', `${s.label} went up to ${usd(s.priceChange.to, { cents: true })}. Still worth it?`, `It was ${usd(s.priceChange.from, { cents: true })}. That is ${usd((s.priceChange.to - s.priceChange.from) * s.perYear)} more a year.`)
    }
    if (s && s.kind === 'subscription' && s.verdict == null && s.lastDate === t.date && s.count <= 4 && daysBetween(s.firstDate, asOf) <= 150) {
      propose(t, 'new_recurring', `${s.label} looks like a new subscription. Keep it?`, `${amt} ${s.cadence}, ${usd(s.annual)} a year. Charged ${s.count} times so far.`)
    }
    if (!s) {
      const twin = sorted.find((o) => o.id !== t.id && o.merchantKey === t.merchantKey && Math.abs(o.amount - t.amount) < 0.01 && o.date <= t.date && daysBetween(o.date, t.date) <= 2 && (o.date < t.date || o.id < t.id))
      if (twin && t.amount >= 10) {
        propose(t, 'duplicate', `Charged twice? ${amt} at ${t.merchant}`, `Two identical charges, ${fmtDay(twin.date)} and ${when}. If only one was real, dispute the other with your card.`)
      }
      if (t.amount >= largeAt) {
        propose(t, 'large', `What's this? ${amt} at ${t.merchant}`, `${when}. It is one of your largest charges this week, and I do not want to guess what it was for.`)
      }
      if (historyDays >= 45 && firstSeen.get(t.merchantKey) === t.date && t.amount >= 75) {
        propose(t, 'new_merchant', `What's this? ${amt} at ${t.merchant}`, `${when}. First time I have seen this merchant.`)
      }
      if (t.category === 'other' && t.amount >= 25) {
        propose(t, 'uncategorized', `What's this? ${amt} at ${t.merchant}`, `${when}. I could not tell what kind of spending this is.`)
      }
    }
  }

  return [...found.values()]
    .sort((a, b) => PRIORITY.indexOf(a.reason) - PRIORITY.indexOf(b.reason) || b.t.amount - a.t.amount)
    .slice(0, limit)
    .map(({ t, reason, question, detail }) => ({
      id: `rv_${t.id}`,
      txnId: t.id,
      reason,
      question,
      detail,
      status: 'open' as const,
      answer: null,
      createdAt: asOf,
    }))
}
