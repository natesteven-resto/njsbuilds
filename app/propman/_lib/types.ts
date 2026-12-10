// PropMan domain model. Pure TypeScript — shared later by the iPhone app and the Supabase schema.

export type PropertyType = 'single' | 'multi' | 'condo' | 'commercial' | 'land' | 'other'

export interface Unit {
  id: string
  label: string
  /** Monthly rent in cents (0 = not set). The current tenant's lease rent. */
  rent: number
}

/** A person (or household) renting a unit. Past tenants keep their record with `moveOut` set. */
export interface Tenant {
  id: string
  propertyId: string
  unitId: string
  name: string
  email: string
  phone: string
  leaseStart?: string
  leaseEnd?: string
  /** Day of month rent is due (1–28). */
  dueDay: number
  /** Security deposit held, cents. */
  deposit?: number
  moveOut?: string
  notes: string
  /** True once the tenant has signed in to the portal (cloud only, read-only here). */
  portalLinked?: boolean
  /** Date the deposit was settled after move-out (returned and/or kept, with an itemized list). */
  depositSettledOn?: string
  /** The itemized statement written at settlement, kept as sent. */
  depositStatement?: string
  /** Months (YYYY-MM) whose late fee was waived. */
  feesWaived?: string[]
  createdAt: number
}

export type IssueKind = 'repair' | 'incident' | 'complaint' | 'inspection' | 'turnover' | 'other'
export type IssueStatus = 'open' | 'scheduled' | 'waiting' | 'done'
export type IssuePriority = 'low' | 'normal' | 'urgent'

export interface IssueNote {
  id?: string
  at: number
  text: string
  /** Who wrote it. Tenant notes come in through the portal. */
  author?: 'landlord' | 'tenant'
  /** Landlord notes are private unless shared; shared notes show in the tenant's portal. */
  shared?: boolean
}

/** Maintenance requests and incidents — anything that happened at a property and needs handling or a record. */
export interface Issue {
  id: string
  propertyId: string
  unitId?: string
  tenantId?: string
  kind: IssueKind
  title: string
  details: string
  priority: IssuePriority
  status: IssueStatus
  /** YYYY-MM-DD the problem was reported / happened. */
  reportedOn: string
  scheduledFor?: string
  vendor: string
  resolvedOn?: string
  /** Transactions (e.g. the repair bill) linked to this issue. */
  transactionIds: string[]
  notes: IssueNote[]
  /** 'tenant' when it came in as a portal request. */
  openedBy?: 'landlord' | 'tenant'
  /** Photos and documents (ids of files kept on this device). */
  files?: string[]
  createdAt: number
  updatedAt: number
}

export type Repeat = 'none' | 'monthly' | 'quarterly' | 'semiannual' | 'yearly'

/** A reminder on the schedule — one-off or recurring (filters, smoke detectors, insurance renewal…). */
export interface Reminder {
  id: string
  title: string
  propertyId?: string
  unitId?: string
  /** Next due date, YYYY-MM-DD. */
  due: string
  repeat: Repeat
  notes: string
  /** Dates it was completed, newest last. A one-off reminder with any entry is done. */
  completed: string[]
  createdAt: number
}

export interface Property {
  id: string
  name: string
  address: string
  city: string
  state: string
  zip: string
  type: PropertyType
  units: Unit[]
  /** Cents. */
  purchasePrice?: number
  purchaseDate?: string
  /** Cents. The land's share of the price; land isn't depreciated. */
  landValue?: number
  /** Cents. Closing costs added to what's depreciated (title, recording, survey — not loan fees). */
  closingCosts?: number
  /** First day it was rented or ready to rent, if later than the purchase. Depreciation starts here. */
  inServiceDate?: string
  /** Accent color used for chips, charts and cards. */
  color: string
  /** The property management company that runs it day to day (finds tenants, collects rent). Empty = you do. */
  managedBy?: string
  createdAt: number
  archived?: boolean
}

export type TxKind = 'income' | 'expense'

export interface Transaction {
  id: string
  /** YYYY-MM-DD (local). */
  date: string
  propertyId: string
  unitId?: string
  kind: TxKind
  categoryId: string
  /** Cents, always positive. Sign comes from kind. */
  amount: number
  payee: string
  memo: string
  /** Payment account label, e.g. "Checking ••1234". */
  account: string
  /** The bank's original description, for rows that came in through bank import. */
  bankText?: string
  /** Who it's from / for, when it matters (deposits, rent). Older rows leave it empty. */
  tenantId?: string
  /** Part of a mortgage payment on this loan (the payment is split into interest, principal and escrow rows). */
  loanId?: string
  /** Receipts / bills (ids of files kept on this device). */
  files?: string[]
  createdAt: number
  updatedAt: number
}

export type LetterKind = 'late' | 'renewal' | 'entry' | 'moveout' | 'welcome' | 'note'

/** A notice or letter sent to a tenant, kept as sent. */
export interface Letter {
  id: string
  tenantId: string
  kind: LetterKind
  subject: string
  body: string
  /** YYYY-MM-DD it was sent. */
  sentOn: string
  /** How it went out. */
  via: 'email' | 'text' | 'copy' | 'print'
  /** For rent reminders: the month (YYYY-MM) it was about. */
  month?: string
  /** For entry notices about a repair. */
  issueId?: string
  createdAt: number
}

export interface Settings {
  businessName: string
  accounts: string[]
  lastPropertyId?: string
  lastAccount?: string
  /** Days after the due day before unpaid rent shows as late. */
  graceDays: number
  /** Charged when rent isn't paid in full by the end of the grace period. */
  lateFee?: LateFee
  /** Days after move-out you have to return the deposit (set by state law; 30 is common). */
  depositReturnDays?: number
  /** Your phone number, for letters to tenants. */
  contactPhone?: string
  /** How tenants pay rent ("Zelle to rent@…, or a check to…"), for letters. */
  payInstructions?: string
  /** Remembered choices from bank imports, keyed by kind + merchant. */
  bankRules?: BankRule[]
  /** Cash flow calendar: starting balance, your own repeating items, and suggestions you turned off. */
  forecast?: ForecastSettings
  /** Expenses you said have no receipt to find (ids), so they stop showing as missing one. */
  noReceipt?: string[]
}

export interface ForecastSettings {
  /** Cents in your rental bank account at the start of `startDate`. */
  startBalance: number
  startDate: string
  items: ForecastItem[]
  /** Keys of worked-out items you switched off. */
  hidden: string[]
}

/** Something you add to the cash flow calendar yourself (insurance, property tax, a planned repair). */
export interface ForecastItem {
  id: string
  label: string
  kind: 'income' | 'expense'
  /** Cents, positive. */
  amount: number
  repeat: 'monthly' | 'yearly' | 'once'
  /** First (or only) date. */
  date: string
  propertyId?: string
}

export interface LateFee {
  mode: 'none' | 'flat' | 'percent'
  /** Cents for flat; percent of the month's rent for percent (e.g. 5 = 5%). */
  value: number
}

/** "Every time HOME DEPOT shows up as money out, it's Repairs at Maple" — or "skip it, that's personal". */
export interface BankRule {
  /** `${kind}:${merchantKey}` */
  key: string
  skip?: boolean
  propertyId?: string
  unitId?: string
  categoryId?: string
  payee?: string
  /** A mortgage payment on this loan (split when imported). */
  loanId?: string
}

/** A mortgage (or other loan) on a property. Payments are split into interest, principal and escrow. */
export interface Loan {
  id: string
  propertyId: string
  lender: string
  /** The usual monthly payment, cents (everything: principal, interest and any escrow). */
  payment: number
  /** Annual interest rate, percent (6.25 = 6.25%). */
  rate: number
  /** Principal still owed, cents, as of `balanceAsOf` (from a loan statement). */
  balance: number
  balanceAsOf: string
  /** Monthly escrow for property taxes / insurance included in the payment, cents. */
  escrowTaxes?: number
  escrowInsurance?: number
  /** Day of month the payment is due (1–28). */
  dueDay?: number
  /** Paid off / refinanced: kept for history. */
  closed?: boolean
  createdAt: number
}

export type VendorTrade = 'plumber' | 'electrician' | 'hvac' | 'handyman' | 'appliance' | 'cleaning' | 'lawn' | 'roofing' | 'pest' | 'painter' | 'locksmith' | 'accountant' | 'lawyer' | 'other'

/** Someone you pay for work: plumber, lawn service, CPA. Payments are matched to them by payee name. */
export interface Vendor {
  id: string
  name: string
  trade: VendorTrade
  phone: string
  email: string
  notes: string
  /** Other names they show up as (bank descriptions, old names). */
  aka?: string[]
  /** You have their W-9 (name, address and tax ID) for the 1099. */
  w9?: boolean
  /** Doesn't get a 1099: a corporation or a store. */
  no1099?: boolean
  createdAt: number
}

export const VENDOR_TRADES: { id: VendorTrade; label: string }[] = [
  { id: 'plumber', label: 'Plumber' },
  { id: 'electrician', label: 'Electrician' },
  { id: 'hvac', label: 'Heating & AC' },
  { id: 'handyman', label: 'Handyman' },
  { id: 'appliance', label: 'Appliance repair' },
  { id: 'cleaning', label: 'Cleaning' },
  { id: 'lawn', label: 'Lawn & snow' },
  { id: 'roofing', label: 'Roofing' },
  { id: 'pest', label: 'Pest control' },
  { id: 'painter', label: 'Painter' },
  { id: 'locksmith', label: 'Locksmith' },
  { id: 'accountant', label: 'Accountant' },
  { id: 'lawyer', label: 'Lawyer' },
  { id: 'other', label: 'Other' },
]

export type DocKind = 'receipt' | 'bill' | 'statement' | 'tax_form' | 'lease' | 'insurance' | 'closing' | 'photo' | 'other'

export const DOC_KINDS: { id: DocKind; label: string; hint: string }[] = [
  { id: 'receipt', label: 'Receipt', hint: 'Home Depot, Lowe’s, a contractor' },
  { id: 'bill', label: 'Bill or invoice', hint: 'Utilities, HOA, property tax' },
  { id: 'statement', label: 'Statement', hint: 'Bank, mortgage or manager' },
  { id: 'tax_form', label: 'Tax form', hint: '1098, 1099, W-9' },
  { id: 'lease', label: 'Lease', hint: 'Signed leases and addendums' },
  { id: 'insurance', label: 'Insurance', hint: 'Policies and declarations' },
  { id: 'closing', label: 'Purchase or closing', hint: 'Closing statement, deed, appraisal' },
  { id: 'photo', label: 'Photo', hint: 'Condition and repair photos' },
  { id: 'other', label: 'Other', hint: '' },
]

/** What the reader found on a file (signed-in only). Money in cents. */
export interface DocRead {
  vendor: string
  /** YYYY-MM-DD printed on it, or empty. */
  date: string
  total?: number
  /** One line: "Lumber, deck screws and exterior paint". */
  summary: string
  items: string[]
  /** expense / income to record in the books; none = nothing to enter (a lease, a policy, a 1098). */
  direction: 'expense' | 'income' | 'none'
  categoryId?: string
  confidence: 'high' | 'medium' | 'low'
  why?: string
  /** Address printed on it (service address, property on a bill). */
  addressSeen?: string
  notes: string[]
}

/** A file kept in Files: a receipt, bill, lease, tax form… Entered = a transaction carries its file. */
export interface Doc {
  id: string
  fileId: string
  name: string
  kind: DocKind
  propertyId?: string
  unitId?: string
  /** YYYY-MM-DD it was added. */
  addedOn: string
  read?: DocRead
  /** Kept for the records only; nothing to put in the books. */
  noEntry?: boolean
  note?: string
  createdAt: number
}

/** A drive for the rentals (repairs, showings, supply runs). Deducted at the IRS rate on Schedule E line 6. */
export interface Trip {
  id: string
  /** YYYY-MM-DD. */
  date: string
  propertyId: string
  /** Total miles driven for this trip (there and back). */
  miles: number
  purpose: string
  createdAt: number
}

export interface DB {
  version: 2
  properties: Property[]
  loans: Loan[]
  vendors: Vendor[]
  tenants: Tenant[]
  transactions: Transaction[]
  issues: Issue[]
  reminders: Reminder[]
  letters: Letter[]
  docs: Doc[]
  trips: Trip[]
  settings: Settings
}

export const PROPERTY_TYPES: { id: PropertyType; label: string }[] = [
  { id: 'single', label: 'Single-family' },
  { id: 'multi', label: 'Multi-family' },
  { id: 'condo', label: 'Condo / Townhome' },
  { id: 'commercial', label: 'Commercial' },
  { id: 'land', label: 'Land' },
  { id: 'other', label: 'Other' },
]

export const PROPERTY_COLORS = [
  '#f0b429', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#fb923c', '#2dd4bf', '#facc15', '#f87171', '#c084fc',
]

export function emptyDB(): DB {
  return {
    version: 2,
    properties: [],
    loans: [],
    vendors: [],
    tenants: [],
    transactions: [],
    issues: [],
    reminders: [],
    letters: [],
    docs: [],
    trips: [],
    settings: { businessName: 'My Rentals', accounts: ['Checking', 'Credit card', 'Cash'], graceDays: 5, lateFee: { mode: 'none', value: 0 }, depositReturnDays: 30 },
  }
}

export const ISSUE_KINDS: { id: IssueKind; label: string }[] = [
  { id: 'repair', label: 'Repair' },
  { id: 'incident', label: 'Incident' },
  { id: 'complaint', label: 'Complaint' },
  { id: 'inspection', label: 'Inspection' },
  { id: 'turnover', label: 'Turnover' },
  { id: 'other', label: 'Other' },
]

export const ISSUE_STATUSES: { id: IssueStatus; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'done', label: 'Done' },
]

export const REPEATS: { id: Repeat; label: string; months: number }[] = [
  { id: 'none', label: 'One time', months: 0 },
  { id: 'monthly', label: 'Every month', months: 1 },
  { id: 'quarterly', label: 'Every 3 months', months: 3 },
  { id: 'semiannual', label: 'Every 6 months', months: 6 },
  { id: 'yearly', label: 'Every year', months: 12 },
]
