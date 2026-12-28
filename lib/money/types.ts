/**
 * Money — shared types.
 *
 * Sign conventions (used everywhere, do not flip):
 *  - Txn.amount: positive = money leaving the account (a purchase, a bill, a
 *    payment sent). Negative = money arriving (paycheck, refund, payment
 *    received on a card). This is the bank-feed convention.
 *  - Account.balance: for depository/investment it is what you HAVE; for
 *    credit/loan it is what you OWE. Always a positive number in normal use.
 *  - APRs are percentages (24.99), never fractions.
 *  - Dates are 'YYYY-MM-DD' strings in the user's local calendar.
 */

export type AccountType = 'depository' | 'credit' | 'loan' | 'investment' | 'other'

export interface Account {
  id: string
  itemId: string | null
  institution: string
  name: string
  mask: string | null
  type: AccountType
  subtype: string | null
  balance: number
  available: number | null
  creditLimit: number | null
  apr: number | null
  aprSource: 'bank' | 'manual' | null
  minPayment: number | null
  statementBalance: number | null
  dueDate: string | null
  promoApr: number | null
  promoEnds: string | null
  isManual: boolean
  hidden: boolean
  updatedAt: string
}

export type CategoryId =
  | 'income' | 'transfer' | 'savings' | 'cc_payment' | 'loan_payment'
  | 'housing' | 'utilities' | 'phone_internet' | 'insurance'
  | 'groceries' | 'gas' | 'transport' | 'health' | 'kids_education' | 'pets' | 'home'
  | 'dining' | 'delivery' | 'coffee' | 'shopping' | 'subscriptions' | 'entertainment'
  | 'fitness' | 'personal_care' | 'travel' | 'gifts_donations' | 'cash'
  | 'interest' | 'fees' | 'taxes' | 'services' | 'other'

/** How a category behaves in the plan. */
export type CategoryClass =
  | 'income'     // money in
  | 'fixed'      // bills you can't skip this month
  | 'essential'  // needs whose amount varies (groceries, gas)
  | 'lifestyle'  // wants
  | 'debt'       // installment-loan payments
  | 'leak'       // interest and fees: money that buys nothing
  | 'saving'     // moved to savings / investments
  | 'transfer'   // moving your own money around; never counted as spending

export interface Txn {
  id: string
  accountId: string
  date: string
  amount: number
  name: string
  merchant: string
  merchantKey: string
  category: CategoryId
  categorySource: 'auto' | 'rule' | 'user' | 'ai'
  pending: boolean
  note: string | null
}

export type Verdict = 'keep' | 'cut' | 'cancelled'

/** Something the user told us about a merchant. Stops repeat questions. */
export interface Rule {
  merchantKey: string
  category: CategoryId | null
  verdict: Verdict | null
  label: string | null
  quiet: boolean
}

export type ReviewReason =
  | 'new_merchant' | 'large' | 'uncategorized' | 'duplicate'
  | 'new_recurring' | 'price_increase' | 'fee'

export interface Review {
  id: string
  txnId: string
  reason: ReviewReason
  question: string
  detail: string
  status: 'open' | 'answered' | 'dismissed'
  answer: string | null
  createdAt: string
}

export interface Profile {
  /** Cash to keep on hand before sending extra to debt. null = auto. */
  bufferTarget: number | null
  /** Extra sent to debt each month on top of minimums. null = auto from cash flow. */
  extraDebtMonthly: number | null
  strategy: 'recommended' | 'avalanche' | 'snowball'
  /** Which debts the payoff plan attacks. */
  scope: 'cards' | 'all'
  employerMatchPct: number | null
  retirementContribPct: number | null
  occupation: string
  goals: string
  notes: string
  /** Where the Monday report is emailed. */
  reportEmail: string
}

export const DEFAULT_PROFILE: Profile = {
  bufferTarget: null,
  extraDebtMonthly: null,
  strategy: 'recommended',
  scope: 'cards',
  employerMatchPct: null,
  retirementContribPct: null,
  occupation: '',
  goals: 'Get out of credit card debt.',
  notes: '',
  reportEmail: '',
}

export interface ItemSummary {
  id: string
  institution: string
  status: 'ok' | 'login_required' | 'error'
  lastSyncedAt: string | null
  accountCount: number
}

export interface BalancePoint {
  date: string
  debt: number
  cash: number
  invested: number
}

export interface AuditRecord {
  id: string
  kind: 'weekly' | 'manual'
  periodStart: string
  periodEnd: string
  createdAt: string
  status: 'ok' | 'failed' | 'sample'
  model: string | null
  report: AuditReport | null
  error: string | null
}

/** What the AI writes. Every number in it must come from the facts it was given. */
export interface AuditReport {
  headline: string
  verdict: 'ahead' | 'on_track' | 'slipping' | 'off_track'
  summary: string
  wins: string[]
  problems: { title: string; detail: string; annualCost: number | null }[]
  actions: { title: string; detail: string; monthlyImpact: number | null; effort: 'minutes' | 'an hour' | 'ongoing' }[]
  debtNote: string
  /** Things being missed: money left on the table, deadlines, unknowns worth closing. */
  opportunities: string[]
  /** What comes after the debt: the order of operations for building wealth. */
  wealthNote: string
  incomeIdeas: string[]
  questions: string[]
}

export interface Snapshot {
  mode: 'demo' | 'live'
  asOf: string
  accounts: Account[]
  transactions: Txn[]
  rules: Rule[]
  reviews: Review[]
  profile: Profile
  items: ItemSummary[]
  history: BalancePoint[]
  audits: AuditRecord[]
}
