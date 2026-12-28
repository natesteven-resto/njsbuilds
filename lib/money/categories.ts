/** Money — the category list, what each one means for the plan, and bank-feed mapping. */

import type { CategoryClass, CategoryId } from './types'

export interface CategoryDef {
  id: CategoryId
  label: string
  cls: CategoryClass
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'income', label: 'Income', cls: 'income' },
  { id: 'housing', label: 'Housing', cls: 'fixed' },
  { id: 'utilities', label: 'Utilities', cls: 'fixed' },
  { id: 'phone_internet', label: 'Phone & internet', cls: 'fixed' },
  { id: 'insurance', label: 'Insurance', cls: 'fixed' },
  { id: 'loan_payment', label: 'Loan payments', cls: 'debt' },
  { id: 'groceries', label: 'Groceries', cls: 'essential' },
  { id: 'gas', label: 'Gas', cls: 'essential' },
  { id: 'transport', label: 'Auto & transport', cls: 'essential' },
  { id: 'health', label: 'Health', cls: 'essential' },
  { id: 'kids_education', label: 'Kids & school', cls: 'essential' },
  { id: 'pets', label: 'Pets', cls: 'essential' },
  { id: 'home', label: 'Home upkeep', cls: 'essential' },
  { id: 'taxes', label: 'Taxes', cls: 'essential' },
  { id: 'services', label: 'Services', cls: 'essential' },
  { id: 'dining', label: 'Restaurants', cls: 'lifestyle' },
  { id: 'delivery', label: 'Food delivery', cls: 'lifestyle' },
  { id: 'coffee', label: 'Coffee', cls: 'lifestyle' },
  { id: 'shopping', label: 'Shopping', cls: 'lifestyle' },
  { id: 'subscriptions', label: 'Subscriptions', cls: 'lifestyle' },
  { id: 'entertainment', label: 'Entertainment', cls: 'lifestyle' },
  { id: 'fitness', label: 'Fitness', cls: 'lifestyle' },
  { id: 'personal_care', label: 'Personal care', cls: 'lifestyle' },
  { id: 'travel', label: 'Travel', cls: 'lifestyle' },
  { id: 'gifts_donations', label: 'Gifts & giving', cls: 'lifestyle' },
  { id: 'cash', label: 'Cash & ATM', cls: 'lifestyle' },
  { id: 'other', label: 'Uncategorized', cls: 'lifestyle' },
  { id: 'interest', label: 'Interest charged', cls: 'leak' },
  { id: 'fees', label: 'Fees', cls: 'leak' },
  { id: 'savings', label: 'Savings & investing', cls: 'saving' },
  { id: 'cc_payment', label: 'Card payment', cls: 'transfer' },
  { id: 'transfer', label: 'Transfer', cls: 'transfer' },
]

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]))

export function cat(id: CategoryId): CategoryDef {
  return BY_ID.get(id) ?? BY_ID.get('other')!
}
export const catLabel = (id: CategoryId) => cat(id).label
export const catClass = (id: CategoryId) => cat(id).cls
export const isCategoryId = (s: string): s is CategoryId => BY_ID.has(s as CategoryId)

/** Counts as spending: everything except income and moving your own money. */
export function isSpend(id: CategoryId): boolean {
  const c = catClass(id)
  return c !== 'income' && c !== 'transfer' && c !== 'saving'
}

/**
 * Map a bank feed's category pair (Plaid "personal finance category":
 * primary + detailed) to ours. `amount` follows our sign convention.
 */
export function fromBankCategory(primary: string | null, detailed: string | null, amount: number): CategoryId {
  const p = (primary || '').toUpperCase()
  const d = (detailed || '').toUpperCase()
  const has = (s: string) => d.includes(s)
  switch (p) {
    case 'INCOME':
      return 'income'
    case 'TRANSFER_IN':
      return 'transfer'
    case 'TRANSFER_OUT':
      return has('SAVINGS') || has('INVESTMENT') ? 'savings' : 'transfer'
    case 'LOAN_PAYMENTS':
      if (has('CREDIT_CARD')) return 'cc_payment'
      if (has('MORTGAGE')) return 'housing'
      return 'loan_payment'
    case 'BANK_FEES':
      return has('INTEREST') ? 'interest' : 'fees'
    case 'ENTERTAINMENT':
      return has('TV_AND_MOVIES') || has('MUSIC') ? 'subscriptions' : 'entertainment'
    case 'FOOD_AND_DRINK':
      if (has('GROCERIES')) return 'groceries'
      if (has('COFFEE')) return 'coffee'
      return 'dining'
    case 'GENERAL_MERCHANDISE':
      if (has('PET')) return 'pets'
      return 'shopping'
    case 'HOME_IMPROVEMENT':
      return 'home'
    case 'MEDICAL':
      return has('VETERINARY') ? 'pets' : 'health'
    case 'PERSONAL_CARE':
      return has('GYM') ? 'fitness' : 'personal_care'
    case 'GENERAL_SERVICES':
      if (has('INSURANCE')) return 'insurance'
      if (has('EDUCATION') || has('CHILDCARE')) return 'kids_education'
      if (has('AUTOMOTIVE')) return 'transport'
      return 'services'
    case 'GOVERNMENT_AND_NON_PROFIT':
      return has('DONATION') ? 'gifts_donations' : 'taxes'
    case 'TRANSPORTATION':
      return has('GAS') ? 'gas' : 'transport'
    case 'TRAVEL':
      return 'travel'
    case 'RENT_AND_UTILITIES':
      if (has('RENT')) return 'housing'
      if (has('TELEPHONE') || has('INTERNET')) return 'phone_internet'
      return 'utilities'
    default:
      return amount < 0 ? 'income' : 'other'
  }
}

/** Merchants the bank feed tends to file under something too broad. */
const KEY_HINTS: [RegExp, CategoryId][] = [
  [/\b(doordash|uber eats|ubereats|grubhub|postmates|instacart)\b/, 'delivery'],
  [/\b(netflix|hulu|disney|hbo|max|peacock|paramount|spotify|apple|youtube|audible|sirius|icloud|dropbox|adobe|openai|chatgpt|amazon prime|prime video|xbox|playstation|nintendo|patreon|onlyfans|ring|nest)\b/, 'subscriptions'],
  [/\b(starbucks|dutch bros|scooter|dunkin|caribou)\b/, 'coffee'],
  [/\b(planet fitness|anytime fitness|genesis health|peloton|orangetheory|crossfit|ymca)\b/, 'fitness'],
  [/\b(late fee|overdraft|nsf|annual fee|foreign transaction|atm fee|service charge|maintenance fee)\b/, 'fees'],
  [/\b(interest charge|purchase interest|finance charge)\b/, 'interest'],
]

export function refineCategory(base: CategoryId, key: string, name: string): CategoryId {
  if (base === 'income' || base === 'transfer' || base === 'cc_payment') return base
  const hay = `${key} ${name.toLowerCase()}`
  for (const [re, id] of KEY_HINTS) if (re.test(hay)) return id
  return base
}

/** Services that overlap: paying for several at once is the classic quiet leak. */
export const SERVICE_FAMILIES: { family: string; label: string; re: RegExp }[] = [
  { family: 'video', label: 'video streaming', re: /\b(netflix|hulu|disney|hbo|max|peacock|paramount|apple tv|youtube tv|prime video|sling|fubo|espn)\b/ },
  { family: 'music', label: 'music streaming', re: /\b(spotify|apple music|pandora|tidal|sirius|youtube music|amazon music)\b/ },
  { family: 'cloud', label: 'cloud storage', re: /\b(icloud|dropbox|google one|google storage|onedrive)\b/ },
  { family: 'fitness', label: 'fitness memberships', re: /\b(planet fitness|anytime fitness|genesis health|peloton|orangetheory|crossfit|ymca|gym)\b/ },
  { family: 'delivery_pass', label: 'delivery memberships', re: /\b(dashpass|uber one|instacart\+|walmart\+|grubhub\+)\b/ },
]
