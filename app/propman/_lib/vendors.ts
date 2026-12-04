// Vendors: who you pay for work, what you've paid them, and whether they need a 1099-NEC.
// Payments aren't tagged with a vendor; they match by payee name (or one of the vendor's other names),
// so everything already in the books — typed, imported, or linked to a repair — counts.

import { categoryById } from './categories'
import type { DB, Issue, Transaction, Vendor } from './types'

/** The IRS threshold for a 1099-NEC (tax years through 2025: $600; $2,000 from 2026 on). */
export function threshold1099(year: number): number {
  return year >= 2026 ? 200000 : 60000
}

/** Paid by card or an app like PayPal: the card company reports it (1099-K), so it doesn't count toward your 1099. */
export const isCardAccount = (account: string) => /card|credit|visa|amex|mastercard|discover|paypal|venmo/i.test(account)

/** Categories that are never "paying a vendor for work". */
/** Paid by a property manager out of your rents: the manager files the 1099, not you. Accounts are named "Managed by …". */
export const isManagerAccount = (account: string) => /^managed by /i.test(account.trim())

const NOT_SERVICE = new Set(['owner_distribution', 'manager_reserve', 'manager_payout', 'mortgage_interest', 'mortgage_principal', 'taxes', 'insurance', 'security_deposit', 'deposit_return', 'deposit_applied', 'owner_draw', 'owner_contribution'])

const norm = (s: string) => s.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ')

export function vendorNames(v: Vendor): Set<string> {
  return new Set([v.name, ...(v.aka ?? [])].map(norm).filter(Boolean))
}

/** The vendor a payee name belongs to, if any. */
export function vendorFor(db: DB, payee: string): Vendor | undefined {
  const p = norm(payee)
  if (!p) return undefined
  return db.vendors.find((v) => vendorNames(v).has(p))
}

export function vendorPayments(db: DB, v: Vendor): Transaction[] {
  const names = vendorNames(v)
  return db.transactions.filter((t) => t.kind === 'expense' && !NOT_SERVICE.has(t.categoryId) && names.has(norm(t.payee)))
}

export function vendorJobs(db: DB, v: Vendor): Issue[] {
  const names = vendorNames(v)
  return db.issues.filter((i) => names.has(norm(i.vendor))).sort((a, b) => b.reportedOn.localeCompare(a.reportedOn))
}

export interface VendorYear {
  year: number
  /** Everything paid in the year. */
  paid: number
  /** The part that counts for a 1099 (not paid by card). */
  reportable: number
  needs1099: boolean
}

export function vendorYear(db: DB, v: Vendor, year: number, payments = vendorPayments(db, v)): VendorYear {
  let paid = 0, reportable = 0
  for (const t of payments) {
    if (!t.date.startsWith(String(year))) continue
    paid += t.amount
    if (!isCardAccount(t.account) && !isManagerAccount(t.account)) reportable += t.amount
  }
  return { year, paid, reportable, needs1099: !v.no1099 && reportable >= threshold1099(year) }
}

/** The 1099 year to focus on: last year in January (forms are due Jan 31), otherwise this year. */
export function focus1099Year(on: string): number {
  const y = parseInt(on.slice(0, 4), 10)
  return on.slice(5, 7) === '01' ? y - 1 : y
}

/** Big stores and utilities — never suggested as vendors. */
const STORES = /home depot|lowe['’]?s|menards|walmart|target|amazon|costco|sam['’]?s club|ace hardware|harbor freight|sherwin|city of|county|treasurer|water|energy|electric co|gas co|evergy|zillow|apartments\.com|propman/i

export interface VendorSuggestion { name: string; count: number; total: number; categoryId: string }

/** Payees you've paid for work who aren't vendors yet, most paid first. */
export function vendorSuggestions(db: DB): VendorSuggestion[] {
  const known = new Set(db.vendors.flatMap((v) => [...vendorNames(v)]))
  const by = new Map<string, VendorSuggestion>()
  const add = (name: string, amount: number, categoryId: string) => {
    const key = norm(name)
    if (!key || known.has(key) || STORES.test(name)) return
    const s = by.get(key) ?? { name: name.trim(), count: 0, total: 0, categoryId }
    s.count += amount > 0 ? 1 : 0
    s.total += amount
    by.set(key, s)
  }
  for (const t of db.transactions) {
    if (t.kind !== 'expense' || NOT_SERVICE.has(t.categoryId) || t.loanId) continue
    const c = categoryById(t.categoryId)
    if (!['repairs', 'cleaning_maintenance', 'legal_professional', 'management_fees', 'commissions', 'capital_improvement', 'other_expense'].includes(c.id)) continue
    add(t.payee, t.amount, t.categoryId)
  }
  for (const i of db.issues) if (i.vendor.trim()) add(i.vendor, 0, 'repairs')
  return [...by.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
}

/** A starting trade for a suggested name. */
export function guessTrade(name: string, categoryId: string): Vendor['trade'] {
  const n = name.toLowerCase()
  if (/plumb|rooter|drain/.test(n)) return 'plumber'
  if (/electric/.test(n)) return 'electrician'
  if (/hvac|heat|air|furnace|cool/.test(n)) return 'hvac'
  if (/appliance/.test(n)) return 'appliance'
  if (/lawn|mow|landscap|snow|yard/.test(n)) return 'lawn'
  if (/roof|gutter/.test(n)) return 'roofing'
  if (/pest|termite|bug/.test(n)) return 'pest'
  if (/paint/.test(n)) return 'painter'
  if (/lock/.test(n)) return 'locksmith'
  if (/clean|maid|turnover|janitor/.test(n)) return 'cleaning'
  if (/cpa|account|tax|bookkeep/.test(n)) return 'accountant'
  if (/law|legal|attorney|esq/.test(n)) return 'lawyer'
  if (/handy/.test(n)) return 'handyman'
  if (categoryId === 'legal_professional') return 'accountant'
  if (categoryId === 'cleaning_maintenance') return 'cleaning'
  return categoryId === 'repairs' ? 'handyman' : 'other'
}
