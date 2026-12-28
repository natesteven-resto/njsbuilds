/**
 * Money — sample household.
 *
 * Invented data, generated relative to today so it always looks current. It
 * lets the app be previewed and tested end to end before a real bank is
 * connected. Nothing here touches the database or any real account.
 */

import { analyze } from './analyze'
import { detectStreams } from './recurring'
import { draftReport } from './report'
import { generateReviews } from './reviews'
import { type Account, type BalancePoint, type CategoryId, DEFAULT_PROFILE, type Rule, type Snapshot, type Txn } from './types'
import { addDays, addMonths, merchantKey, monthStart, round2, toDate } from './util'

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const acct = (a: Partial<Account> & Pick<Account, 'id' | 'name' | 'type' | 'balance'>, asOf: string): Account => ({
  itemId: 'demo',
  institution: 'Sample Bank',
  mask: null,
  subtype: null,
  available: null,
  creditLimit: null,
  apr: null,
  aprSource: null,
  minPayment: null,
  statementBalance: null,
  dueDate: null,
  promoApr: null,
  promoEnds: null,
  isManual: false,
  hidden: false,
  updatedAt: asOf,
  ...a,
})

export function demoSnapshot(asOf: string): Snapshot {
  const rand = rng(20261228)
  const between = (lo: number, hi: number) => round2(lo + rand() * (hi - lo))
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]
  const start = monthStart(addMonths(asOf, -7))

  const accounts: Account[] = [
    acct({ id: 'chk', institution: 'Plains State Bank', name: 'Everyday Checking', mask: '2204', type: 'depository', subtype: 'checking', balance: 4820.44, available: 4820.44 }, asOf),
    acct({ id: 'sav', institution: 'Plains State Bank', name: 'Savings', mask: '8830', type: 'depository', subtype: 'savings', balance: 6310.0, available: 6310.0 }, asOf),
    acct({ id: 'c1', institution: 'Summit Card', name: 'Summit Rewards', mask: '4417', type: 'credit', subtype: 'credit card', balance: 14280.12, creditLimit: 18000, apr: 27.24, aprSource: 'bank', minPayment: 463, statementBalance: 14102.5, dueDate: addDays(asOf, 9) }, asOf),
    acct({ id: 'c2', institution: 'Harbor One', name: 'Harbor Cash Back', mask: '9021', type: 'credit', subtype: 'credit card', balance: 8940.77, creditLimit: 10000, apr: 29.99, aprSource: 'bank', minPayment: 312, statementBalance: 8815.2, dueDate: addDays(asOf, 14) }, asOf),
    acct({ id: 'c3', institution: 'Meridian', name: 'Meridian Double', mask: '3310', type: 'credit', subtype: 'credit card', balance: 6150.3, creditLimit: 9500, apr: 24.49, aprSource: 'bank', minPayment: 187, statementBalance: 6021.9, dueDate: addDays(asOf, 19) }, asOf),
    acct({ id: 'c4', institution: 'Northstar', name: 'Northstar Card', mask: '7765', type: 'credit', subtype: 'credit card', balance: 3420.55, creditLimit: 6000, apr: 22.99, aprSource: 'bank', minPayment: 103, statementBalance: 3388.0, dueDate: addDays(asOf, 5) }, asOf),
    acct({ id: 'c5', institution: 'Volt Electronics', name: 'Volt Store Card', mask: '1180', type: 'credit', subtype: 'credit card', balance: 640.0, creditLimit: 2500, apr: 31.99, aprSource: 'bank', minPayment: 35, promoApr: 0, promoEnds: addMonths(asOf, 4), statementBalance: 640, dueDate: addDays(asOf, 22) }, asOf),
    acct({ id: 'auto', institution: 'Lakeside Auto Finance', name: 'Auto Loan', mask: '5502', type: 'loan', subtype: 'auto', balance: 21300.0, apr: 7.9, aprSource: 'bank', minPayment: 612 }, asOf),
    acct({ id: 'mort', institution: 'Prairie Home Lending', name: 'Mortgage', mask: '0091', type: 'loan', subtype: 'mortgage', balance: 246000.0, apr: 6.375, aprSource: 'bank', minPayment: 2145 }, asOf),
    acct({ id: 'k401', institution: 'Ridgeline Retirement', name: '401(k)', mask: '6612', type: 'investment', subtype: '401k', balance: 84210.0 }, asOf),
  ]

  const txns: Txn[] = []
  let n = 0
  const add = (accountId: string, date: string, amount: number, name: string, merchant: string, category: CategoryId) => {
    if (date < start || date > asOf) return
    txns.push({ id: `d${++n}`, accountId, date, amount: round2(amount), name, merchant, merchantKey: merchantKey(merchant), category, categorySource: 'auto', pending: false, note: null })
  }
  const dom = (ms: string, day: number) => {
    const d = toDate(ms)
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    return ms.slice(0, 8) + String(Math.min(day, last)).padStart(2, '0')
  }

  // Paychecks: one biweekly, one twice a month.
  for (let d = addDays(asOf, -4); d >= start; d = addDays(d, -14)) add('chk', d, -3950.0, 'DIRECT DEP KEYSTONE MFG PAYROLL', 'Keystone Manufacturing', 'income')

  // Monthly bills, card interest, card payments.
  const cards: [string, number, number, number][] = [['c1', 14280, 27.24, 500], ['c2', 8940, 29.99, 325], ['c3', 6150, 24.49, 200], ['c4', 3420, 22.99, 125]]
  for (let m = 7; m >= 0; m--) {
    const ms = monthStart(addMonths(asOf, -m))
    add('chk', dom(ms, 15), -1650.0, 'DIRECT DEP LAKEVIEW SCHOOLS PAYROLL', 'Lakeview Schools Payroll', 'income')
    add('chk', dom(ms, 31), -1650.0, 'DIRECT DEP LAKEVIEW SCHOOLS PAYROLL', 'Lakeview Schools Payroll', 'income')
    add('chk', dom(ms, 1), 2145.0, 'PRAIRIE HOME LENDING MTG PMT', 'Prairie Home Lending', 'housing')
    add('chk', dom(ms, 5), 612.0, 'LAKESIDE AUTO FIN LOAN PMT', 'Lakeside Auto Finance', 'loan_payment')
    add('chk', dom(ms, 12), between(138, 262), 'CITY POWER & LIGHT BILLPAY', 'City Power & Light', 'utilities')
    add('chk', dom(ms, 18), between(44, 158), 'MIDLAND GAS SERVICE BILLPAY', 'Midland Gas Service', 'utilities')
    add('chk', dom(ms, 22), between(96, 121), 'CITY WATER & TRASH', 'City Water & Trash', 'utilities')
    add('chk', dom(ms, 8), m <= 2 ? 104.99 : 89.99, 'COX COMMUNICATIONS INTERNET', 'Cox Internet', 'phone_internet')
    add('chk', dom(ms, 15), 228.4, 'VERIZON WIRELESS PAYMENTS', 'Verizon Wireless', 'phone_internet')
    add('chk', dom(ms, 20), 286.0, 'STATE FARM INSURANCE', 'State Farm', 'insurance')
    add('chk', dom(ms, 3), 240.0, 'ELITE VOLLEYBALL CLUB DUES', 'Elite Volleyball Club', 'kids_education')
    add('chk', dom(ms, 10), 180.0, 'RIVERSIDE MUSIC ACADEMY', 'Riverside Music Academy', 'kids_education')
    add('chk', dom(ms, 2), 200.0, 'TRANSFER TO SAVINGS 8830', 'Transfer to Savings', 'savings')
    add('c4', dom(ms, 9), between(44, 61), 'GREAT CLIPS 4471', 'Great Clips', 'personal_care')
    add('chk', dom(ms, 1), 980.0, 'BRIGHT START CHILDCARE', 'Bright Start Childcare', 'kids_education')
    add('chk', dom(ms, 25), 489.0, 'HONDA FINANCIAL LEASE PMT', 'Honda Lease', 'transport')
    for (const day of [3, 17]) {
      add('chk', dom(ms, day), 100.0, 'ATM WITHDRAWAL 4TH & MAIN', 'ATM Withdrawal', 'cash')
      add('chk', dom(ms, day), 3.5, 'NON-NETWORK ATM FEE', 'ATM Fee', 'fees')
    }
    for (const [id, bal, apr, pmt] of cards) {
      const b = bal * (1 - 0.012 * m)
      add(id, dom(ms, 24), (b * apr) / 1200, 'PURCHASE INTEREST CHARGE', 'Interest Charge', 'interest')
      add('chk', dom(ms, 14), pmt, `CARD PAYMENT ••${accounts.find((a) => a.id === id)?.mask}`, 'Card Payment', 'cc_payment')
      add(id, dom(ms, 15), -pmt, 'PAYMENT THANK YOU', 'Card Payment', 'cc_payment')
    }
    add('chk', dom(ms, 14), 35, 'CARD PAYMENT ••1180', 'Card Payment', 'cc_payment')
  }

  // Subscriptions, stepping back a month at a time from a day near today.
  const subs: [string, string, number, number, CategoryId, number?, number?][] = [
    ['NETFLIX.COM', 'Netflix', 22.99, 11, 'subscriptions', 19.99, 2],
    ['HULU 877-8244858', 'Hulu', 18.99, 3, 'subscriptions'],
    ['DISNEY PLUS', 'Disney+', 15.99, 19, 'subscriptions'],
    ['HBO MAX', 'Max', 16.99, 24, 'subscriptions'],
    ['PEACOCK TV', 'Peacock', 10.99, 7, 'subscriptions', 7.99, 1],
    ['PARAMOUNT+', 'Paramount+', 12.99, 15, 'subscriptions'],
    ['SPOTIFY USA', 'Spotify', 16.99, 21, 'subscriptions'],
    ['APPLE.COM/BILL APPLE MUSIC', 'Apple Music', 10.99, 27, 'subscriptions'],
    ['APPLE.COM/BILL ICLOUD', 'iCloud', 9.99, 13, 'subscriptions'],
    ['DROPBOX', 'Dropbox', 11.99, 16, 'subscriptions'],
    ['AMAZON PRIME MEMBERSHIP', 'Amazon Prime', 14.99, 9, 'subscriptions'],
    ['GOOGLE YOUTUBE PREMIUM', 'YouTube Premium', 13.99, 5, 'subscriptions'],
    ['AUDIBLE', 'Audible', 14.95, 18, 'subscriptions'],
    ['PLANET FITNESS', 'Planet Fitness', 24.99, 17, 'fitness'],
    ['PELOTON MEMBERSHIP', 'Peloton', 44.0, 25, 'fitness'],
    ['ADOBE CREATIVE CLOUD', 'Adobe', 59.99, 2, 'subscriptions'],
    ['OPENAI CHATGPT SUBSCR', 'ChatGPT', 20.0, 20, 'subscriptions'],
    ['MICROSOFT XBOX GAME PASS', 'Xbox Game Pass', 19.99, 23, 'subscriptions'],
    ['SIRIUSXM RADIO', 'SiriusXM', 23.99, 10, 'subscriptions'],
    ['RING PROTECT', 'Ring', 9.99, 26, 'subscriptions'],
    ['DOORDASH DASHPASS', 'DashPass', 9.99, 12, 'subscriptions'],
    ['CHEWY AUTOSHIP', 'Chewy', 68.4, 14, 'pets'],
  ]
  for (const [name, merchant, price, back, category, oldPrice, raisedAgo] of subs) {
    const anchor = addDays(asOf, -back)
    for (let k = 0; k <= 8; k++) add('c1', addMonths(anchor, -k), oldPrice != null && raisedAgo != null && k >= raisedAgo ? oldPrice : price, name, merchant, category)
  }
  // A subscription that started three months ago.
  for (let k = 0; k < 3; k++) add('c1', addMonths(addDays(asOf, -4), -k), 14.99, 'CALM.COM SUBSCRIPTION', 'Calm', 'subscriptions')

  // Day-to-day spending.
  const dining = ['Chick-fil-A', 'Five Guys', 'Texas Roadhouse', 'Chipotle', 'Olive Garden', 'Thai House', 'Panera', 'Buffalo Wild Wings']
  const fun = ['Ticketmaster', 'Topgolf', 'AMC Theatres', 'Main Event']
  const totalDays = Math.max(1, Math.round((toDate(asOf).getTime() - toDate(start).getTime()) / 86400000))
  for (let i = 0; i <= totalDays; i++) {
    const d = addDays(start, i)
    const late = i / totalDays // 0 at the start of history, 1 today
    if (rand() < 0.28) add('chk', d, between(72, 188), 'KROGER #0042', 'Kroger', 'groceries')
    if (rand() < 0.07) add('c4', d, between(182, 338), 'COSTCO WHSE #0612', 'Costco', 'groceries')
    if (rand() < 0.26) add('c4', d, between(38, 72), 'CHEVRON 348 OUTSIDE', 'Chevron', 'gas')
    if (rand() < 0.4) { const m = pick(dining); add('c2', d, between(24, 112), m.toUpperCase(), m, 'dining') }
    if (rand() < 0.24) add('c2', d, between(23, 54), 'DD DOORDASH', 'DoorDash', 'delivery')
    if (rand() < 0.47) { const m = rand() < 0.6 ? 'Starbucks' : "Scooter's Coffee"; add('c2', d, between(5.25, 9.6), m.toUpperCase(), m, 'coffee') }
    if (rand() < 0.38) add('c3', d, between(9, 118), 'AMAZON.COM AMZN.COM/BILL', 'Amazon', 'shopping')
    if (rand() < 0.08) add('c3', d, between(58, 164), 'TARGET 00021', 'Target', 'shopping')
    if (rand() < 0.05) add('c3', d, between(42, 268), 'THE HOME DEPOT 2204', 'Home Depot', 'home')
    if (rand() < 0.07) add('chk', d, between(12, 64), 'WALGREENS #7712', 'Walgreens', 'health')
    // Nights out roughly triple over the period: the "lifestyle creep" the audit should catch.
    const dayOfMonth = Number(d.slice(8, 10))
    const outings = late < 0.5 ? [13] : [6, 13, 20, 27]
    if (outings.includes(dayOfMonth)) { const m = pick(fun); add('c2', d, between(68, 112), m.toUpperCase(), m, 'entertainment') }
    if (rand() < 0.03) add('c3', d, between(28, 124), 'ETSY.COM', 'Etsy', 'gifts_donations')
  }

  // Trips, fees and the handful of things worth a question this week.
  add('c1', dom(monthStart(addMonths(asOf, -5)), 6), 642.4, 'SOUTHWEST AIR', 'Southwest Airlines', 'travel')
  add('c1', dom(monthStart(addMonths(asOf, -5)), 19), 486.2, 'MARRIOTT HOTELS', 'Marriott', 'travel')
  add('c1', dom(monthStart(addMonths(asOf, -2)), 11), 518.8, 'SOUTHWEST AIR', 'Southwest Airlines', 'travel')
  add('c1', dom(monthStart(addMonths(asOf, -1)), 7), 731.0, 'AIRBNB', 'Airbnb', 'travel')
  add('chk', dom(monthStart(addMonths(asOf, -4)), 27), 36.0, 'OVERDRAFT ITEM FEE', 'Overdraft Fee', 'fees')
  add('c2', dom(monthStart(addMonths(asOf, -2)), 16), 40.0, 'LATE PAYMENT FEE', 'Late Fee', 'fees')
  add('c4', addDays(asOf, -5), 40.0, 'LATE PAYMENT FEE', 'Late Fee', 'fees')
  add('c3', addDays(asOf, -3), 1284.17, 'SQ *PRAIRIE HEATING & AIR', 'Prairie Heating & Air', 'home')
  add('c4', addDays(asOf, -6), 64.2, 'SHELL OIL 57444', 'Shell', 'gas')
  add('c4', addDays(asOf, -5), 64.2, 'SHELL OIL 57444', 'Shell', 'gas')
  add('chk', addDays(asOf, -2), 212.0, 'VENMO PAYMENT J HARTMAN', 'Venmo J Hartman', 'other')
  add('c3', addDays(asOf, -8), 148.6, 'SP LUMEN OUTDOORS', 'Lumen Outdoors', 'shopping')

  txns.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))

  const rules: Rule[] = [
    { merchantKey: merchantKey('Chewy'), category: null, verdict: 'keep', label: null, quiet: true },
    { merchantKey: merchantKey('Spotify'), category: null, verdict: 'keep', label: null, quiet: true },
    { merchantKey: merchantKey('Netflix'), category: null, verdict: 'keep', label: null, quiet: false },
    { merchantKey: merchantKey('Paramount+'), category: null, verdict: 'cut', label: null, quiet: true },
    { merchantKey: merchantKey('Audible'), category: null, verdict: 'cut', label: null, quiet: true },
  ]

  const history: BalancePoint[] = []
  for (let m = 7; m >= 0; m--) {
    history.push({
      date: m === 0 ? asOf : monthStart(addMonths(asOf, -m + 1)),
      debt: round2(33431.74 - m * 415),
      cash: round2(11130.44 + (m % 3) * 380 - m * 60),
      invested: round2(84210 - m * 1180),
    })
  }

  const snap: Snapshot = {
    mode: 'demo',
    asOf,
    accounts,
    transactions: txns,
    rules,
    reviews: [],
    profile: { ...DEFAULT_PROFILE, employerMatchPct: 4, retirementContribPct: 3, occupation: 'Operations manager' },
    items: [{ id: 'demo', institution: 'Sample data', status: 'ok', lastSyncedAt: asOf + 'T11:00:00Z', accountCount: accounts.length }],
    history,
    audits: [],
  }
  snap.reviews = generateReviews(txns, detectStreams(txns, rules, asOf), rules, [], asOf)
  snap.audits = [{
    id: 'sample',
    kind: 'weekly',
    periodStart: addDays(asOf, -6),
    periodEnd: asOf,
    createdAt: asOf + 'T12:00:00Z',
    status: 'sample',
    model: null,
    report: draftReport(analyze(snap)),
    error: null,
  }]
  return snap
}
