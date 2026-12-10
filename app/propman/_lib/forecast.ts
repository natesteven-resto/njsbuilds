// Cash flow calendar: a running bank balance by day, from what's already happened plus what's coming.
//
// What's coming is worked out from the books, so there's little to type in:
// - Rent from tenants on properties you collect yourself (each tenant's rent on their due day).
// - Payouts from a property manager (their usual monthly amount, on their usual day).
// - Mortgage payments from each open loan (the payment on its due day).
// - Bills that repeat in your bank history: monthly ones (seen in 2 of the last 3 months) and yearly
//   ones (insurance, property tax: seen about a year ago and not since).
// - Anything you add yourself.
// Money that moves inside a manager's account never touches your bank, so it isn't counted; neither
// are credit card rows (the card bill is what leaves your bank).
// A projected item is dropped for a month once the real one is in the books.

import { addDays, addMonths, daysInMonth, monthKey, pad2, parseISO } from './dates'
import { currentTenant, isManaged } from './reports'
import type { DB, ForecastItem, Transaction } from './types'
import { isCardAccount, isManagerAccount } from './vendors'

export type SourceKind = 'rent' | 'payout' | 'loan' | 'bill' | 'yearly' | 'item'

export interface Source {
  key: string
  kind: SourceKind
  label: string
  /** Cents; positive = money in, negative = money out. */
  amount: number
  /** "Monthly on the 1st", "Yearly on Mar 14". */
  when: string
  propertyId?: string
  hidden: boolean
  /** Dates it lands on between from and to (inclusive). */
  dates(from: string, to: string): string[]
  /** Already in the books for that month? */
  paidIn(month: string, actual: Transaction[]): boolean
}

export interface DayEntry { key: string; label: string; amount: number; projected: boolean; propertyId?: string; txId?: string }
export interface Day { date: string; entries: DayEntry[]; net: number; balance: number | null }
export interface MonthView {
  month: string
  days: Day[]
  /** Balance at the start of the month (null before the starting balance date). */
  opening: number | null
  closing: number | null
  moneyIn: number
  moneyOut: number
  low: { date: string; balance: number } | null
  hasStart: boolean
}

const ORD = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Accounts whose money is really in your bank. */
export const countsAsBank = (account: string) => !isManagerAccount(account) && !isCardAccount(account)
export const signed = (t: Transaction) => (t.kind === 'income' ? t.amount : -t.amount)

function monthly(day: number, from: string, to: string, startOn?: string, endOn?: string): string[] {
  const out: string[] = []
  let m = from.slice(0, 7) + '-01'
  while (m <= to) {
    const { y, m: mm } = parseISO(m)
    const d = `${y}-${pad2(mm)}-${pad2(Math.min(day, daysInMonth(y, mm - 1)))}`
    if (d >= from && d <= to && (!startOn || d >= startOn) && (!endOn || d <= endOn)) out.push(d)
    m = addMonths(m, 1)
  }
  return out
}

function yearly(first: string, from: string, to: string): string[] {
  const out: string[] = []
  const { m, d } = parseISO(first)
  for (let y = parseISO(from).y; y <= parseISO(to).y; y++) {
    const date = `${y}-${pad2(m)}-${pad2(Math.min(d, daysInMonth(y, m - 1)))}`
    if (date >= from && date <= to && date >= first) out.push(date)
  }
  return out
}

const payeeKey = (t: Transaction) => t.payee.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }

/** Categories that aren't regular bills: handled elsewhere, or one-offs. */
const NOT_BILL = new Set(['rent', 'manager_payout', 'owner_distribution', 'manager_reserve', 'owner_draw', 'owner_contribution', 'mortgage_interest', 'mortgage_principal', 'security_deposit', 'deposit_return', 'deposit_applied', 'capital_improvement', 'late_fees'])

export function forecastSources(db: DB, on: string): Source[] {
  const f = db.settings.forecast
  const hidden = new Set(f?.hidden ?? [])
  const out: Omit<Source, 'hidden'>[] = []
  const live = new Set(db.properties.filter((p) => !p.archived).map((p) => p.id))
  const since120 = addDays(on, -120)

  // Properties a manager runs (marked on the property, or with recent manager statements): their rent reaches you as a payout instead.
  const managed = new Set([
    ...db.properties.filter(isManaged).map((p) => p.id),
    ...db.transactions.filter((t) => isManagerAccount(t.account) && t.date >= since120).map((t) => t.propertyId),
  ])

  // Rent you collect yourself.
  for (const p of db.properties) {
    if (!live.has(p.id) || managed.has(p.id)) continue
    for (const u of p.units) {
      const t = currentTenant(db.tenants, u.id, on)
      if (!t || !u.rent) continue
      out.push({
        key: 'rent:' + t.id, kind: 'rent', label: t.name + ' · rent', amount: u.rent, when: 'Monthly on the ' + ORD(t.dueDay || 1), propertyId: p.id,
        dates: (a, b) => monthly(t.dueDay || 1, a, b, undefined, t.moveOut),
        paidIn: (m, act) => act.some((x) => x.date.startsWith(m) && x.kind === 'income' && x.categoryId === 'rent' && (x.tenantId === t.id || x.payee.toLowerCase().includes(t.name.toLowerCase().split(' ')[0]))),
      })
    }
  }

  // Payouts from each manager: their usual amount over the last few statements.
  const byMgr = new Map<string, Transaction[]>()
  for (const t of db.transactions) if (t.categoryId === 'owner_distribution' && isManagerAccount(t.account) && t.date >= addDays(on, -200)) byMgr.set(t.account, [...(byMgr.get(t.account) ?? []), t])
  for (const [account, rows] of byMgr) {
    const months = new Map<string, number>()
    for (const r of rows) months.set(monthKey(r.date), (months.get(monthKey(r.date)) ?? 0) + r.amount)
    const recent = [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 3).map(([, v]) => v)
    const amount = Math.round(recent.reduce((s, v) => s + v, 0) / recent.length)
    const day = median(rows.map((r) => parseISO(r.date).d))
    const name = account.trim().replace(/^managed by /i, '')
    if (amount > 0) out.push({
      key: 'payout:' + account, kind: 'payout', label: name + ' payout', amount, when: 'Monthly, about the ' + ORD(day) + (recent.length > 1 ? ' (average of the last ' + recent.length + ')' : ''),
      dates: (a, b) => monthly(day, a, b),
      paidIn: (m, act) => act.some((x) => x.date.startsWith(m) && x.categoryId === 'manager_payout'),
    })
  }

  // Mortgages.
  for (const l of db.loans) {
    if (l.closed || !l.payment) continue
    const p = db.properties.find((x) => x.id === l.propertyId)
    out.push({
      key: 'loan:' + l.id, kind: 'loan', label: l.lender + ' mortgage' + (p ? ' · ' + p.name : ''), amount: -l.payment, when: 'Monthly on the ' + ORD(l.dueDay || 1), propertyId: l.propertyId,
      dates: (a, b) => monthly(l.dueDay || 1, a, b),
      paidIn: (m, act) => act.some((x) => x.date.startsWith(m) && x.loanId === l.id),
    })
  }

  // Bills that repeat in your bank history.
  const bank = db.transactions.filter((t) => countsAsBank(t.account) && !t.loanId && !NOT_BILL.has(t.categoryId) && payeeKey(t))
  const groups = new Map<string, Transaction[]>()
  for (const t of bank) { const k = t.kind + '|' + payeeKey(t); groups.set(k, [...(groups.get(k) ?? []), t]) }
  const thisMonth = on.slice(0, 7)
  const last3 = [1, 2, 3].map((n) => addMonths(thisMonth + '-01', -n).slice(0, 7))
  for (const [k, rows] of groups) {
    rows.sort((a, b) => a.date.localeCompare(b.date))
    const latest = rows[rows.length - 1]
    const seen = new Set(rows.map((r) => monthKey(r.date)))
    const sign = latest.kind === 'income' ? 1 : -1
    const name = latest.payee.trim()
    const matches = (x: Transaction) => x.kind === latest.kind && payeeKey(x) === k.split('|')[1]
    if (last3.filter((m) => seen.has(m)).length >= 2) {
      const day = parseISO(latest.date).d
      out.push({
        key: 'bill:' + k, kind: 'bill', label: name, amount: sign * latest.amount, when: 'Monthly on the ' + ORD(day) + ' (from your bank)', propertyId: latest.propertyId,
        dates: (a, b) => monthly(day, a, b, addDays(latest.date, 1)),
        paidIn: (m, act) => act.some((x) => x.date.startsWith(m) && matches(x)),
      })
      continue
    }
    // Yearly: paid 10–14 months ago and not in the last 9 months.
    const old = rows.filter((r) => r.date >= addMonths(on, -14) && r.date <= addMonths(on, -10))
    if (old.length && !rows.some((r) => r.date > addMonths(on, -9))) {
      const first = old[old.length - 1]
      const { m, d } = parseISO(first.date)
      out.push({
        key: 'yearly:' + k, kind: 'yearly', label: name, amount: sign * first.amount, when: 'Yearly on ' + MON[m - 1] + ' ' + d + ' (from your bank)', propertyId: first.propertyId,
        dates: (a, b) => yearly(first.date, a, b).filter((x) => x > first.date),
        paidIn: (mo, act) => act.some((x) => x.date.startsWith(mo) && matches(x)),
      })
    }
  }

  // Your own.
  for (const it of f?.items ?? []) out.push(itemSource(it))

  return out.map((s) => ({ ...s, hidden: hidden.has(s.key) }))
}

export function itemSource(it: ForecastItem): Omit<Source, 'hidden'> {
  const amount = it.kind === 'income' ? it.amount : -it.amount
  const { m, d } = parseISO(it.date)
  const when = it.repeat === 'monthly' ? 'Monthly on the ' + ORD(d) : it.repeat === 'yearly' ? 'Yearly on ' + MON[m - 1] + ' ' + d : 'Once, ' + MON[m - 1] + ' ' + d
  return {
    key: 'item:' + it.id, kind: 'item', label: it.label, amount, when, propertyId: it.propertyId,
    dates: (a, b) => (it.repeat === 'monthly' ? monthly(d, a, b, it.date) : it.repeat === 'yearly' ? yearly(it.date, a, b) : it.date >= a && it.date <= b ? [it.date] : []),
    paidIn: () => false,
  }
}

/** The calendar for one month (YYYY-MM). */
export function buildMonth(db: DB, month: string, on: string): MonthView {
  const f = db.settings.forecast
  const hasStart = !!f?.startDate
  const start = f?.startDate || on
  const startBal = f?.startBalance ?? 0
  const { y, m } = parseISO(month + '-01')
  const first = month + '-01'
  const last = `${month}-${pad2(daysInMonth(y, m - 1))}`

  const actual = db.transactions.filter((t) => countsAsBank(t.account) && t.date <= on)
  const sources = forecastSources(db, on).filter((s) => !s.hidden)

  // Everything from the starting date through the end of this month, by day.
  const from = start < first ? start : first
  const byDay = new Map<string, DayEntry[]>()
  const push = (date: string, e: DayEntry) => byDay.set(date, [...(byDay.get(date) ?? []), e])
  for (const t of db.transactions) {
    if (!countsAsBank(t.account) || t.date < from || t.date > last || t.date > on) continue
    push(t.date, { key: 'tx:' + t.id, label: t.payee || 'Transaction', amount: signed(t), projected: false, propertyId: t.propertyId, txId: t.id })
  }
  const projFrom = on > from ? on : from
  if (projFrom <= last) {
    for (const s of sources) {
      for (const date of s.dates(projFrom, last)) {
        if (s.paidIn(date.slice(0, 7), actual)) continue
        push(date, { key: s.key, label: s.label, amount: s.amount, projected: true, propertyId: s.propertyId })
      }
    }
  }

  // Running balance from the starting date.
  // The starting balance already includes anything in the books up to and including its date.
  const counts = (d: string, e: DayEntry) => e.projected || d > start
  const netOf = (d: string) => (byDay.get(d) ?? []).reduce((s, e) => s + (counts(d, e) ? e.amount : 0), 0)
  let bal = startBal
  for (let d = start; d < first; d = addDays(d, 1)) bal += netOf(d)
  const days: Day[] = []
  let opening: number | null = first > start ? bal : first === start ? startBal : null
  let low: MonthView['low'] = null
  let moneyIn = 0, moneyOut = 0
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const entries = (byDay.get(d) ?? []).sort((a, b) => Number(a.projected) - Number(b.projected) || b.amount - a.amount)
    const net = entries.reduce((s, e) => s + e.amount, 0)
    for (const e of entries) if (e.amount > 0) moneyIn += e.amount; else moneyOut -= e.amount
    const counted = netOf(d)
    let balance: number | null = null
    if (d >= start) {
      if (d === start) bal = startBal
      bal += counted
      balance = bal
      if (d >= on && (!low || bal < low.balance)) low = { date: d, balance: bal }
    }
    days.push({ date: d, entries, net, balance })
  }
  const closing = days[days.length - 1].balance
  return { month, days, opening, closing, moneyIn, moneyOut, low, hasStart }
}
