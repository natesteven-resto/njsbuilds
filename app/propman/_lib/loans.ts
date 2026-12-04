// Mortgages: split one bank payment into interest (deductible), principal (not) and escrow
// (property taxes / insurance). Interest is worked out from the balance and rate, the way a
// standard amortizing loan charges it, so each month's split is right without looking anything up.

import { monthKey } from './dates'
import type { DB, Loan, Transaction } from './types'

export interface Split {
  interest: number
  principal: number
  taxes: number
  insurance: number
}

type NewTx = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>

export const splitTotal = (s: Split) => s.interest + s.principal + s.taxes + s.insurance

/** Principal still owed: the statement balance minus principal paid since. */
export function loanBalance(db: DB, loan: Loan, before?: string): number {
  let paid = 0
  for (const t of db.transactions) {
    if (t.loanId !== loan.id || t.categoryId !== 'mortgage_principal' || t.date <= loan.balanceAsOf) continue
    if (before && t.date >= before) continue
    paid += t.amount
  }
  return Math.max(0, loan.balance - paid)
}

/** One month's interest on the current balance. */
export function monthlyInterest(balance: number, rate: number): number {
  return Math.round((balance * rate) / 1200)
}

/** How a payment of `amount` on `date` splits. Anything over the usual payment goes to principal. */
export function splitPayment(db: DB, loan: Loan, amount: number, date: string): Split {
  let taxes = loan.escrowTaxes ?? 0
  let insurance = loan.escrowInsurance ?? 0
  if (taxes + insurance > amount) { taxes = 0; insurance = 0 }
  const rest = amount - taxes - insurance
  const interest = Math.min(rest, monthlyInterest(loanBalance(db, loan, date), loan.rate))
  return { interest, principal: rest - interest, taxes, insurance }
}

/** The transactions one split payment books. */
export function splitTransactions(loan: Loan, split: Split, base: { date: string; account: string; bankText?: string }): NewTx[] {
  const row = (categoryId: string, amount: number, memo: string): NewTx => ({
    date: base.date, propertyId: loan.propertyId, kind: 'expense', categoryId, amount, payee: loan.lender, memo,
    account: base.account, loanId: loan.id, ...(base.bankText ? { bankText: base.bankText } : {}),
  })
  const out: NewTx[] = []
  if (split.interest > 0) out.push(row('mortgage_interest', split.interest, 'Mortgage interest'))
  if (split.principal > 0) out.push(row('mortgage_principal', split.principal, 'Mortgage principal'))
  if (split.taxes > 0) out.push(row('taxes', split.taxes, 'Property taxes (escrow)'))
  if (split.insurance > 0) out.push(row('insurance', split.insurance, 'Insurance (escrow)'))
  return out
}

export interface LoanPayment { date: string; total: number; split: Split; ids: string[] }

/** Past payments on a loan, newest first (rows on the same date are one payment). */
export function loanPayments(db: DB, loan: Loan): LoanPayment[] {
  const byDate = new Map<string, LoanPayment>()
  for (const t of db.transactions) {
    if (t.loanId !== loan.id) continue
    const p = byDate.get(t.date) ?? { date: t.date, total: 0, split: { interest: 0, principal: 0, taxes: 0, insurance: 0 }, ids: [] }
    p.total += t.amount
    p.ids.push(t.id)
    if (t.categoryId === 'mortgage_interest') p.split.interest += t.amount
    else if (t.categoryId === 'mortgage_principal') p.split.principal += t.amount
    else if (t.categoryId === 'taxes') p.split.taxes += t.amount
    else if (t.categoryId === 'insurance') p.split.insurance += t.amount
    byDate.set(t.date, p)
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date))
}

/** Interest paid on a loan in a calendar year (what the lender's Form 1098 should show). */
export function interestForYear(db: DB, loan: Loan, year: string): number {
  return db.transactions.filter((t) => t.loanId === loan.id && t.categoryId === 'mortgage_interest' && t.date.startsWith(year)).reduce((a, t) => a + t.amount, 0)
}

/** This month's due date for a loan, and whether a payment is already recorded this month. */
export function loanThisMonth(db: DB, loan: Loan, on: string): { due: string | null; paid: boolean } {
  const month = monthKey(on)
  const paid = db.transactions.some((t) => t.loanId === loan.id && monthKey(t.date) === month)
  if (!loan.dueDay) return { due: null, paid }
  const d = Math.min(Math.max(loan.dueDay, 1), 28)
  return { due: month + '-' + (d < 10 ? '0' + d : String(d)), paid }
}

/** Open loans whose usual payment matches a bank amount exactly. */
export function loansMatching(db: DB, amount: number): Loan[] {
  return db.loans.filter((l) => !l.closed && l.payment === amount && db.properties.some((p) => p.id === l.propertyId && !p.archived))
}
