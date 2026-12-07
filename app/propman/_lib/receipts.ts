// Missing receipts: expenses big enough that the IRS expects proof, with no receipt or bill attached.
// Pure functions so the phone app can reuse them.

import { categoryById } from './categories'
import type { DB, Transaction } from './types'
import { isManagerAccount } from './vendors'

/** The IRS wants a receipt for business expenses of $75 or more. */
export const RECEIPT_MIN = 7500

/** Spending where a receipt or invoice is the proof. (Mortgages, taxes, insurance and utilities have their own statements.) */
const NEEDS_RECEIPT = new Set(['advertising', 'auto_travel', 'cleaning_maintenance', 'commissions', 'legal_professional', 'repairs', 'supplies', 'licenses', 'other_expense', 'capital_improvement'])

export function missingReceipts(db: DB, opts: { since?: string } = {}): Transaction[] {
  const skip = new Set(db.settings.noReceipt ?? [])
  return db.transactions
    .filter((t) => t.kind === 'expense' && t.amount >= RECEIPT_MIN && NEEDS_RECEIPT.has(t.categoryId) && !t.loanId
      && !t.files?.length && !skip.has(t.id) && !isManagerAccount(t.account) && (!opts.since || t.date >= opts.since))
    .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
}

/** The tax years still worth finding receipts for: this one and last. */
export const receiptsSince = (on: string) => (Number(on.slice(0, 4)) - 1) + '-01-01'

export const receiptReason = (t: Transaction) => categoryById(t.categoryId).id === 'capital_improvement'
  ? 'Keep this one for as long as you own the property; it’s depreciated for years.'
  : ''
