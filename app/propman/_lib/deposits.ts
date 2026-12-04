// Security deposits: what each tenant paid, what's still held, and the move-out settlement
// (return some or all, keep some with reasons). Pure functions, shared with Today and the tenant page.

import { addDays, daysBetween, fmtDate, today } from './dates'
import { fmtMoney } from './money'
import type { DB, Tenant, Transaction } from './types'

export const DEPOSIT_IN = 'security_deposit'
export const DEPOSIT_OUT = 'deposit_return'
export const DEPOSIT_KEPT = 'deposit_applied'
const DEPOSIT_CATS = new Set([DEPOSIT_IN, DEPOSIT_OUT, DEPOSIT_KEPT])

export interface DepositLedger {
  /** The deposit on the lease (tenant record). */
  agreed: number
  /** Deposit money recorded in the books. */
  received: number
  returned: number
  kept: number
  /** Still holding: what was received (or the lease amount if it was never recorded) minus returned and kept. */
  held: number
  /** True when the lease says there's a deposit but no payment of it is in the books. */
  notInBooks: boolean
  entries: Transaction[]
}

/** Which tenant a deposit transaction belongs to. Tagged rows say so; older rows are matched by unit and dates. */
function belongsTo(db: DB, t: Transaction, tenant: Tenant): boolean {
  if (t.tenantId) return t.tenantId === tenant.id
  if (t.propertyId !== tenant.propertyId) return false
  const single = db.properties.find((p) => p.id === tenant.propertyId)?.units.length === 1
  if (t.unitId ? t.unitId !== tenant.unitId : !single) return false
  // Same unit: pick the tenancy the date falls closest to.
  const others = db.tenants.filter((x) => x.unitId === tenant.unitId)
  const dist = (x: Tenant) => {
    const start = x.leaseStart ?? '0000-01-01'
    const end = x.moveOut ?? '9999-12-31'
    if (t.date < start) return daysBetween(t.date, start)
    if (t.date > end) return daysBetween(end, t.date)
    return 0
  }
  let best = tenant
  for (const x of others) if (dist(x) < dist(best)) best = x
  return best.id === tenant.id
}

export function depositLedger(db: DB, tenant: Tenant): DepositLedger {
  const entries = db.transactions.filter((t) => DEPOSIT_CATS.has(t.categoryId) && belongsTo(db, t, tenant)).sort((a, b) => a.date.localeCompare(b.date))
  let received = 0, returned = 0, kept = 0
  for (const t of entries) {
    if (t.categoryId === DEPOSIT_IN) received += t.amount
    else if (t.categoryId === DEPOSIT_OUT) returned += t.amount
    else kept += t.amount
  }
  const agreed = tenant.deposit ?? 0
  const base = received || agreed
  return { agreed, received, returned, kept, held: Math.max(0, base - returned - kept), notInBooks: received === 0 && agreed > 0, entries }
}

/** When the deposit has to be back to a tenant who moved out. */
export function depositDueBy(db: DB, tenant: Tenant): string | null {
  if (!tenant.moveOut) return null
  return addDays(tenant.moveOut, db.settings.depositReturnDays ?? 30)
}

export type DeductionKind = 'rent' | 'damage' | 'cleaning' | 'other'
export const DEDUCTION_KINDS: { id: DeductionKind; label: string }[] = [
  { id: 'rent', label: 'Unpaid rent' },
  { id: 'damage', label: 'Damage' },
  { id: 'cleaning', label: 'Cleaning' },
  { id: 'other', label: 'Other' },
]
export interface Deduction { kind: DeductionKind; reason: string; amount: number }

type NewTx = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>

/**
 * The transactions a move-out settlement books:
 * - each deduction becomes income (rent → Rent, the rest → Other income), and
 * - one "Deposit kept" line moves that money out of the deposit (not on the P&L), so cash still balances;
 * - the refund is a "Security deposit returned" payment to the tenant.
 */
export function settlementTransactions(tenant: Tenant, date: string, deductions: Deduction[], refund: number, account: string): NewTx[] {
  const base = { date, propertyId: tenant.propertyId, unitId: tenant.unitId, tenantId: tenant.id, payee: tenant.name, account }
  const out: NewTx[] = []
  let kept = 0
  for (const d of deductions) {
    if (d.amount <= 0) continue
    kept += d.amount
    out.push({ ...base, kind: 'income', categoryId: d.kind === 'rent' ? 'rent' : 'other_income', amount: d.amount, memo: 'Kept from deposit: ' + (d.reason.trim() || DEDUCTION_KINDS.find((k) => k.id === d.kind)!.label.toLowerCase()) })
  }
  if (kept > 0) out.push({ ...base, kind: 'expense', categoryId: DEPOSIT_KEPT, amount: kept, memo: 'Deposit kept (see itemized list)' })
  if (refund > 0) out.push({ ...base, kind: 'expense', categoryId: DEPOSIT_OUT, amount: refund, memo: 'Deposit refund' })
  return out
}

/** Plain-text itemized statement to send the tenant (most states require one within the return deadline). */
export function settlementLetter(opts: { tenant: Tenant; address: string; landlord: string; held: number; deductions: Deduction[]; refund: number; date: string }): string {
  const { tenant, address, landlord, held, deductions, refund, date } = opts
  const lines = deductions.filter((d) => d.amount > 0)
  const kept = lines.reduce((a, d) => a + d.amount, 0)
  const owes = Math.max(0, kept - held)
  const row = (label: string, amount: string) => label + ' '.repeat(Math.max(2, 38 - label.length)) + amount
  return [
    'Security deposit statement',
    fmtDate(date, { year: true }),
    '',
    'Tenant: ' + tenant.name,
    'Rental: ' + address,
    tenant.moveOut ? 'Move-out: ' + fmtDate(tenant.moveOut, { year: true }) : '',
    '',
    row('Deposit held', fmtMoney(held)),
    ...lines.map((d) => row('  Less: ' + (d.reason.trim() || DEDUCTION_KINDS.find((k) => k.id === d.kind)!.label), '−' + fmtMoney(d.amount))),
    row(owes > 0 ? 'Amount you still owe' : 'Refund to you', fmtMoney(owes > 0 ? owes : refund)),
    '',
    owes > 0 ? 'Please contact me to arrange payment of the balance.' : refund > 0 ? 'Your refund is on its way.' : 'No refund is due.',
    '',
    landlord,
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
}

/** Deposits that still need settling after a move-out, for Today. */
export function depositsDue(db: DB, on: string = today()): { tenant: Tenant; held: number; dueBy: string; daysLeft: number }[] {
  const out: { tenant: Tenant; held: number; dueBy: string; daysLeft: number }[] = []
  for (const t of db.tenants) {
    if (!t.moveOut || t.moveOut > on || t.depositSettledOn) continue
    if (daysBetween(t.moveOut, on) > 180) continue
    const held = depositLedger(db, t).held
    if (held <= 0) continue
    const dueBy = depositDueBy(db, t)!
    out.push({ tenant: t, held, dueBy, daysLeft: daysBetween(on, dueBy) })
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft)
}
