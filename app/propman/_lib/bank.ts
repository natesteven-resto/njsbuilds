// Bank statement import: read a CSV from any bank, guess the columns, and match each row
// to a property + category using the landlord's saved rules, tenants and past transactions.
// Pure functions only, so it can be tested and later shared with the iPhone app.

import { categoryById } from './categories'
import { loansMatching } from './loans'
import { isCurrentTenant } from './reports'
import type { BankRule, DB, Tenant, TxKind } from './types'

// ── CSV ─────────────────────────────────────────────────────────

/** RFC 4180-ish parser: quotes, escaped quotes, CRLF, comma / semicolon / tab. */
export function parseCSV(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const firstLines = src.split(/\r?\n/).slice(0, 20).join('\n')
  const count = (c: string) => firstLines.split(c).length
  const delim = count('\t') > count(',') && count('\t') > count(';') ? '\t' : count(';') > count(',') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === delim) { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((x) => x.trim())) rows.push(row.map((x) => x.trim()))
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((x) => x.trim())) rows.push(row.map((x) => x.trim()))
  return rows
}

// ── Columns ─────────────────────────────────────────────────────

export interface ColumnMap {
  /** Index of the header row; data starts on the next row. */
  headerRow: number
  date: number
  description: number
  /** One signed amount column… */
  amount: number
  /** …or separate money-out / money-in columns (-1 when not used). */
  debit: number
  credit: number
  /** Positive amounts are money out (most credit-card exports). */
  flip: boolean
}

const has = (h: string, re: RegExp) => re.test(h.toLowerCase())

/** Find the header row and guess which column is which. */
export function guessColumns(rows: string[][]): ColumnMap | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const h = rows[r]
    const find = (re: RegExp, not?: RegExp) => h.findIndex((x) => has(x, re) && !(not && has(x, not)))
    let date = find(/^(trans(action)?\.? ?)?date$|^posted|^posting date|^date posted|^trans(action)? date/)
    if (date < 0) date = find(/date/)
    if (date < 0) continue
    let description = find(/^description$|^payee$|^merchant|^name$|^transaction description|^original description/)
    if (description < 0) description = find(/description|payee|merchant|narrative|details|memo|^name/, /date|amount|type/)
    const amount = find(/^amount$|^amount \(|transaction amount|^amt$/)
    const debit = find(/debit|withdrawal|money out|^charge|payments? and debits|^spent/, /credit card/)
    const credit = find(/credit|deposit|money in|^received/, /credit card|debit/)
    if (description < 0) continue
    if (amount < 0 && debit < 0 && credit < 0) continue
    const map: ColumnMap = { headerRow: r, date, description, amount: amount >= 0 ? amount : -1, debit: amount >= 0 ? -1 : debit, credit: amount >= 0 ? -1 : credit, flip: false }
    // A single amount column where most rows are positive is a card statement: positive = a charge.
    if (map.amount >= 0) {
      const vals = rows.slice(r + 1).map((x) => parseAmount(x[map.amount] ?? '')).filter((v): v is number => v !== null && v !== 0)
      const pos = vals.filter((v) => v > 0).length
      map.flip = vals.length >= 4 && pos / vals.length > 0.75
    }
    return map
  }
  return guessHeaderless(rows)
}

/** Some banks (Wells Fargo) export no header row: find the columns from the values. */
function guessHeaderless(rows: string[][]): ColumnMap | null {
  const sample = rows.slice(0, 30)
  if (sample.length < 1) return null
  const width = Math.max(...sample.map((r) => r.length))
  const share = (col: number, test: (v: string) => boolean) => sample.filter((r) => test(r[col] ?? '')).length / sample.length
  let date = -1, amount = -1, description = -1, best = 0
  for (let c = 0; c < width; c++) {
    if (date < 0 && share(c, (v) => parseBankDate(v) !== null) > 0.8) { date = c; continue }
    if (amount < 0 && share(c, (v) => /\d/.test(v) && parseAmount(v) !== null) > 0.8) { amount = c; continue }
    const len = sample.reduce((n, r) => n + (/[a-z]{3}/i.test(r[c] ?? '') ? (r[c] ?? '').length : 0), 0)
    if (len > best) { best = len; description = c }
  }
  if (date < 0 || amount < 0 || description < 0) return null
  return { headerRow: -1, date, description, amount, debit: -1, credit: -1, flip: false }
}

/** "$1,234.56", "-12.00", "(12.00)", "12.00-", "12.00 CR" → signed cents. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim()
  if (!s) return null
  let sign = 1
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1) }
  if (/\s*(cr)$/i.test(s)) { s = s.replace(/\s*cr$/i, '') }
  if (/\s*(dr)$/i.test(s)) { sign = -sign; s = s.replace(/\s*dr$/i, '') }
  if (s.endsWith('-')) { sign = -sign; s = s.slice(0, -1) }
  s = s.replace(/[$€£\s,]/g, '')
  if (s.startsWith('-')) { sign = -sign; s = s.slice(1) }
  if (s.startsWith('+')) s = s.slice(1)
  if (!/^\d*\.?\d+$/.test(s)) return null
  return sign * Math.round(Number(s) * 100)
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

/** Bank dates → YYYY-MM-DD. US order (month first) for slashes. */
export function parseBankDate(raw: string): string | null {
  const s = raw.trim()
  const pad = (n: number) => String(n).padStart(2, '0')
  const ok = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100 ? `${y}-${pad(m)}-${pad(d)}` : null)
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return ok(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/)
  if (m) {
    let y = +m[3]
    if (y < 100) y += 2000
    return ok(y, +m[1], +m[2])
  }
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (m) return ok(+m[1], +m[2], +m[3])
  m = s.match(/^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i)
  if (m && MONTHS[m[1].toLowerCase()]) return ok(+m[3], MONTHS[m[1].toLowerCase()], +m[2])
  m = s.match(/^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})/i)
  if (m && MONTHS[m[2].toLowerCase()]) return ok(+m[3], MONTHS[m[2].toLowerCase()], +m[1])
  return null
}

export interface BankLine {
  /** Row number in the file (for keys). */
  n: number
  date: string
  text: string
  kind: TxKind
  /** Cents, positive. */
  amount: number
}

/** Apply a column map. Rows without a date or amount (totals, blank lines) are dropped. */
export function readLines(rows: string[][], map: ColumnMap): { lines: BankLine[]; dropped: number } {
  const lines: BankLine[] = []
  let dropped = 0
  rows.slice(map.headerRow + 1).forEach((r, i) => {
    const date = parseBankDate(r[map.date] ?? '')
    let cents: number | null = null
    if (map.amount >= 0) cents = parseAmount(r[map.amount] ?? '')
    else {
      const out = parseAmount(r[map.debit] ?? '')
      const inn = parseAmount(r[map.credit] ?? '')
      if (out) cents = -Math.abs(out)
      else if (inn) cents = Math.abs(inn)
    }
    if (map.flip && cents !== null) cents = -cents
    const text = (r[map.description] ?? '').replace(/\s+/g, ' ').trim()
    if (!date || !cents) { dropped++; return }
    lines.push({ n: i, date, text, kind: cents > 0 ? 'income' : 'expense', amount: Math.abs(cents) })
  })
  return { lines, dropped }
}

// ── Merchant names ──────────────────────────────────────────────

const NOISE = new Set([
  'pos', 'debit', 'credit', 'purchase', 'purchases', 'checkcard', 'check', 'card', 'visa', 'mastercard', 'mc', 'recurring', 'pmt', 'payment',
  'payments', 'ach', 'online', 'withdrawal', 'web', 'ppd', 'ccd', 'tel', 'id', 'sq', 'tst', 'pp', 'paypal', 'inst', 'xfer', 'electronic',
  'bill', 'pay', 'billpay', 'autopay', 'auto', 'des', 'indn', 'co', 'from', 'to', 'the', 'via', 'on', 'transaction', 'dbt', 'crd', 'in', 'store',
  'mobile', 'number', 'preauthorized', 'authorized', 'aut', 'ref', 'conf', 'confirmation', 'trace', 'txn', 'trn', 'memo', 'ext', 'llc', 'inc', 'com', 'www',
])
const STATES = new Set('al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc'.split(' '))
const P2P = /\b(zelle|venmo|cash ?app|square cash|apple cash|paypal)\b/i

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\b(conf(irmation)?|ref|trace|id|txn|trn)\s*(#|no\.?|:)\s*\S+/g, ' ')
    .replace(/[*#:/\\_.,'"()[\]|-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/\d{2,}/.test(w) && !/^\d+$/.test(w) && !/^x+\d*$/.test(w))
}

/** "… AUSTIN TX" at the end of card lines: drop the state and the city before it. */
function dropPlace(w: string[]) {
  if (w.length > 1 && STATES.has(w[w.length - 1])) {
    w.pop()
    if (w.length > 1) w.pop()
  }
}

/** Stable key for "the same merchant", e.g. "POS DEBIT HOME DEPOT #6512 AUSTIN TX" → "home depot". */
export function merchantKey(text: string): string {
  const w = words(text).filter((x) => !NOISE.has(x))
  dropPlace(w)
  return w.slice(0, 3).join(' ') || text.trim().toLowerCase().slice(0, 24)
}

const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase())

/** Readable payee: "Zelle payment from MARIA GARCIA" → "Maria Garcia"; "HOME DEPOT #6512" → "Home Depot". */
export function prettyPayee(text: string): string {
  const w = words(text).filter((x) => !NOISE.has(x) && !P2P.test(x) && x !== 'app' && x !== 'cash')
  dropPlace(w)
  // Two real words ("Home Depot"), three for people ("Maria J Garcia"); short joiners don't count ("City of Austin").
  const want = P2P.test(text) ? 3 : 2
  const out: string[] = []
  let real = 0
  for (const x of w) {
    if (real >= want) break
    out.push(x)
    if (!['of', 'and', 'de', 'la', 'st'].includes(x)) real++
  }
  return title(out.join(' ')).replace(/\b(Of|And|De|La)\b/g, (m) => m.toLowerCase()) || text.slice(0, 40)
}

// ── Matching ────────────────────────────────────────────────────

export type MatchSource = 'rule' | 'tenant' | 'history' | 'guess' | 'duplicate' | 'none' | 'you' | 'copied' | 'bulk'

export interface Suggestion {
  propertyId: string
  unitId?: string
  categoryId: string
  payee: string
  skip: boolean
  source: MatchSource
  /** Short human reason, e.g. "Rent from Maria Garcia". */
  why: string
  /** Existing transaction this looks like a copy of. */
  duplicateOf?: string
  /** A mortgage payment on this loan: booked as interest + principal (+ escrow) when added. */
  loanId?: string
}

/** Category placeholder for a mortgage payment that will be split. */
export const LOAN_CATEGORY = 'mortgage_interest'

export const ruleKey = (kind: TxKind, text: string) => kind + ':' + merchantKey(text)

function tenantFor(line: BankLine, tenants: Tenant[]): Tenant | undefined {
  if (line.kind !== 'income') return undefined
  const text = ' ' + words(line.text).join(' ') + ' '
  const hits = tenants.filter((t) => {
    const parts = t.name.toLowerCase().split(/[\s&,]+/).filter((p) => p.length >= 3 && !['and', 'the'].includes(p))
    if (!parts.length) return false
    const last = parts[parts.length - 1]
    // Full name, or last name when it is distinctive enough.
    return parts.every((p) => text.includes(' ' + p + ' ')) || (last.length >= 4 && text.includes(' ' + last + ' '))
  })
  return hits.length === 1 ? hits[0] : undefined
}

/**
 * Suggest how to book each bank line. Order: duplicate → your saved rule → tenant name →
 * a past transaction from the same merchant → rent amount match → nothing.
 */
export function suggest(lines: BankLine[], db: DB): Suggestion[] {
  const props = db.properties.filter((p) => !p.archived)
  const only = props.length === 1 ? props[0].id : ''
  const tenants = db.tenants.filter((t) => isCurrentTenant(t))
  const rules = new Map((db.settings.bankRules ?? []).map((r) => [r.key, r]))
  const propOk = (id?: string) => !!id && props.some((p) => p.id === id)

  // Learn from what's already in the books (newest wins).
  const byText = new Map<string, { propertyId: string; unitId?: string; categoryId: string; payee: string }>()
  const byPayee = new Map<string, { propertyId: string; unitId?: string; categoryId: string; payee: string }>()
  for (const t of [...db.transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    const v = { propertyId: t.propertyId, unitId: t.unitId, categoryId: t.categoryId, payee: t.payee }
    if (t.bankText) byText.set(t.kind + ':' + merchantKey(t.bankText), v)
    if (t.payee.trim()) byPayee.set(t.kind + ':' + t.payee.trim().toLowerCase(), v)
  }

  // Rent amounts → unit, only when the amount is unique.
  const rentUnits = new Map<number, { propertyId: string; unitId: string; label: string }[]>()
  for (const p of props) for (const u of p.units) if (u.rent > 0) rentUnits.set(u.rent, [...(rentUnits.get(u.rent) ?? []), { propertyId: p.id, unitId: u.id, label: p.name + (p.units.length > 1 ? ' · ' + u.label : '') }])

  // Possible duplicates: same kind and amount within 3 days; each existing row absorbs one line.
  // A split mortgage payment is several rows in the books; compare the bank line against their total.
  const used = new Set<string>()
  const dayMs = 86_400_000
  const existing: { id: string; kind: TxKind; amount: number; date: string; tx: (typeof db.transactions)[number] }[] = []
  const groups = new Map<string, (typeof existing)[number]>()
  for (const t of db.transactions) {
    if (!t.loanId) { existing.push({ id: t.id, kind: t.kind, amount: t.amount, date: t.date, tx: t }); continue }
    const key = t.loanId + '|' + t.date
    const g = groups.get(key)
    if (g) g.amount += t.amount
    else groups.set(key, { id: key, kind: 'expense', amount: t.amount, date: t.date, tx: t })
  }
  existing.push(...groups.values())
  const findDup = (l: BankLine) => {
    const t0 = Date.parse(l.date)
    const hit = existing.find((t) => !used.has(t.id) && t.kind === l.kind && t.amount === l.amount && Math.abs(Date.parse(t.date) - t0) <= 3 * dayMs)
    if (hit) used.add(hit.id)
    return hit?.tx
  }
  const loanFor = (id?: string) => db.loans.find((x) => x.id === id && !x.closed && propOk(x.propertyId))

  return lines.map((l) => {
    const payee = prettyPayee(l.text)
    const base: Suggestion = { propertyId: only, categoryId: '', payee, skip: false, source: 'none', why: '' }

    const dup = findDup(l)
    if (dup) return { ...base, propertyId: dup.propertyId, unitId: dup.unitId, categoryId: dup.categoryId, payee: dup.payee || payee, loanId: dup.loanId, skip: true, source: 'duplicate', why: 'Already in your books', duplicateOf: dup.id }

    const rule: BankRule | undefined = rules.get(ruleKey(l.kind, l.text))
    if (rule?.skip) return { ...base, skip: true, source: 'rule', why: 'You skip these' }
    // Mortgage: a saved rule for this lender, or the exact monthly payment of one loan.
    const ruleLoan = l.kind === 'expense' ? loanFor(rule?.loanId) : undefined
    const amountLoans = l.kind === 'expense' ? loansMatching(db, l.amount) : []
    const loan = ruleLoan ?? (amountLoans.length === 1 ? amountLoans[0] : undefined)
    if (loan) return { ...base, propertyId: loan.propertyId, categoryId: LOAN_CATEGORY, loanId: loan.id, payee: loan.lender, source: ruleLoan ? 'rule' : 'history', why: 'Mortgage · split into interest + principal' }
    if (rule && propOk(rule.propertyId) && rule.categoryId) {
      return { ...base, propertyId: rule.propertyId!, unitId: rule.unitId, categoryId: rule.categoryId, payee: rule.payee || payee, source: 'rule', why: 'Same as last time' }
    }

    const t = tenantFor(l, tenants)
    if (t && propOk(t.propertyId)) return { ...base, propertyId: t.propertyId, unitId: t.unitId, categoryId: 'rent', payee: t.name, source: 'tenant', why: 'Rent from ' + t.name }

    const h = byText.get(ruleKey(l.kind, l.text)) ?? byPayee.get(l.kind + ':' + payee.toLowerCase())
    if (h && propOk(h.propertyId) && categoryById(h.categoryId).kind === l.kind) {
      return { ...base, propertyId: h.propertyId, unitId: h.unitId, categoryId: h.categoryId, payee: h.payee || payee, source: 'history', why: 'Like your past ' + categoryById(h.categoryId).name.toLowerCase() }
    }

    const rent = l.kind === 'income' ? rentUnits.get(l.amount) : undefined
    if (rent?.length === 1) return { ...base, propertyId: rent[0].propertyId, unitId: rent[0].unitId, categoryId: 'rent', source: 'guess', why: 'Matches rent for ' + rent[0].label }

    return base
  })
}

