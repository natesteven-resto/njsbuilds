// The year-end tax packet: everything a tax preparer asks for, worked out from the books.

import { categoryById } from './categories'
import { needsAttention } from './docs'
import { mileageByYear } from './mileage'
import { missingReceipts } from './receipts'
import { depreciationByProperty, missingSetup, type PropertyDepreciation } from './depreciation'
import { interestForYear } from './loans'
import { buildScheduleE, type ScheduleEReport } from './reports'
import type { DB, Loan, Property, Transaction, Vendor } from './types'
import { isManagerAccount, vendorYear } from './vendors'

export interface LoanLine { loan: Loan; property?: Property; interest: number }
export interface VendorLine { vendor: Vendor; paid: number; reportable: number }
export interface ManagerLine { name: string; rent: number; fees: number; repairs: number; payouts: number; properties: string[] }
export interface TodoItem { text: string; href?: string }

export interface TaxPacket {
  year: number
  se: ScheduleEReport
  depreciation: PropertyDepreciation[]
  loans: LoanLine[]
  vendors1099: VendorLine[]
  managers: ManagerLine[]
  transactions: Transaction[]
  /** Receipts and photos on this year's transactions. */
  fileCount: number
  todo: TodoItem[]
}

export function buildTaxPacket(db: DB, year: number): TaxPacket {
  const y = String(year)
  const se = buildScheduleE(db, year)
  const depreciation = depreciationByProperty(db, se.columns, year)
  const props = new Map(db.properties.map((p) => [p.id, p]))
  const transactions = db.transactions.filter((t) => t.date.startsWith(y)).sort((a, b) => a.date.localeCompare(b.date))

  const loans: LoanLine[] = db.loans
    .map((loan) => ({ loan, property: props.get(loan.propertyId), interest: interestForYear(db, loan, y) }))
    .filter((l) => l.interest > 0 || !l.loan.closed)

  const vendors1099: VendorLine[] = db.vendors
    .map((vendor) => ({ vendor, ...vendorYear(db, vendor, year) }))
    .filter((v) => v.needs1099)
    .map(({ vendor, paid, reportable }) => ({ vendor, paid, reportable }))
    .sort((a, b) => b.reportable - a.reportable)

  const byManager = new Map<string, ManagerLine>()
  for (const t of transactions) {
    if (!isManagerAccount(t.account)) continue
    const name = t.account.trim().replace(/^managed by /i, '')
    const m = byManager.get(name) ?? { name, rent: 0, fees: 0, repairs: 0, payouts: 0, properties: [] }
    const pname = props.get(t.propertyId)?.name
    if (pname && !m.properties.includes(pname)) m.properties.push(pname)
    const c = categoryById(t.categoryId)
    if (t.kind === 'income' && c.pl) m.rent += t.amount
    else if (t.categoryId === 'management_fees' || t.categoryId === 'commissions') m.fees += t.amount
    else if (t.categoryId === 'owner_distribution') m.payouts += t.amount
    else if (t.kind === 'expense' && c.pl) m.repairs += t.amount
    byManager.set(name, m)
  }
  const managers = [...byManager.values()]

  const fileCount = transactions.reduce((s, t) => s + (t.files?.length ?? 0), 0)

  const todo: TodoItem[] = []
  for (const p of se.columns) {
    const miss = missingSetup(p)
    if (miss.length) todo.push({ text: `Set up depreciation for ${p.name} (add its ${miss.join(', ')}). Until then line 18 is $0 for it.`, href: '/propman/properties/' + p.id + '#depreciation' })
  }
  for (const l of loans) if (l.interest > 0) todo.push({ text: `Check the ${l.loan.lender} Form 1098 says about ${money(l.interest)} of interest${l.property ? ' for ' + l.property.name : ''}. If it’s different, use the 1098.`, href: l.property ? '/propman/properties/' + l.property.id : undefined })
  const manualInterest = transactions.filter((t) => t.categoryId === 'mortgage_interest' && !t.loanId).length
  if (manualInterest && !db.loans.length) todo.push({ text: 'Compare your mortgage interest with each lender’s Form 1098 (sent in January).' })
  for (const m of managers) todo.push({ text: `${m.name} will send a year-end statement and usually a 1099-MISC for the rent they collected (${money(m.rent)} in your books). Check that they match.` })
  for (const v of vendors1099) if (!v.vendor.w9) todo.push({ text: `Get a W-9 from ${v.vendor.name} — you owe them a 1099-NEC for ${money(v.reportable)}.`, href: '/propman/vendors/' + v.vendor.id })
  if (vendors1099.length) todo.push({ text: `File ${vendors1099.length === 1 ? 'the 1099-NEC' : 'the ' + vendors1099.length + ' 1099-NECs'} and send copies to the vendors by January 31, ${year + 1}.` })
  const waiting = needsAttention(db)
  if (waiting) todo.push({ text: `${waiting} file${waiting === 1 ? '' : 's'} in Files still need${waiting === 1 ? 's' : ''} a property and a category before ${waiting === 1 ? 'it counts' : 'they count'}.`, href: '/propman/files' })
  const noProof = missingReceipts(db).filter((t) => t.date.startsWith(y))
  if (noProof.length) todo.push({ text: `${noProof.length} expense${noProof.length === 1 ? '' : 's'} of $75 or more (${money(noProof.reduce((a, t) => a + t.amount, 0))}) ha${noProof.length === 1 ? 's' : 've'} no receipt attached. Add ${noProof.length === 1 ? 'it' : 'them'}, or mark the ones that have none.`, href: '/propman/files#missing' })
  const miles = mileageByYear(db).find((m) => m.year === year)
  if (miles) todo.push({ text: `${miles.trips} trip${miles.trips === 1 ? '' : 's'}, ${Math.round(miles.miles).toLocaleString('en-US')} miles at ${miles.rate}¢ = ${money(miles.amount)} is in line 6 (auto and travel). Your preparer will ask for the car’s total miles for the year too.`, href: '/propman/mileage' })
  else if (year >= Number(new Date().getFullYear()) - 1) todo.push({ text: 'No drives logged. Trips to your rentals are deductible at the IRS mileage rate; log them under Mileage.', href: '/propman/mileage' })
  const other = transactions.filter((t) => t.categoryId === 'other_expense' || t.categoryId === 'other_income').length
  if (other) todo.push({ text: `${other} transaction${other === 1 ? ' is' : 's are'} coded “Other”. Give them a real category if you can.`, href: '/propman/transactions' })

  return { year, se, depreciation, loans, vendors1099, managers, transactions, fileCount, todo }
}

const money = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
