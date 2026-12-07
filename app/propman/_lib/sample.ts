import { addDays, addMonths, pad2, daysInMonth, lastNMonths, today } from './dates'
import type { DB, Issue, Property, Reminder, Tenant, Transaction } from './types'

/** Deterministic PRNG so the sample portfolio looks the same every time. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function buildSample(): DB {
  const rand = rng(20261113)
  const now = Date.now()
  const months = lastNMonths(14)

  const maple: Property = {
    id: 'p_maple', name: 'Maple St Duplex', address: '412 Maple St', city: 'Wichita', state: 'KS', zip: '67203',
    type: 'multi', color: '#f0b429', createdAt: now, purchasePrice: 18500000, purchaseDate: '2021-06-15',
    units: [
      { id: 'u_maple_a', label: 'Unit A', rent: 115000 },
      { id: 'u_maple_b', label: 'Unit B', rent: 109500 },
    ],
  }
  const oak: Property = {
    id: 'p_oak', name: 'Oak Ave House', address: '1808 Oak Ave', city: 'Derby', state: 'KS', zip: '67037',
    type: 'single', color: '#34d399', createdAt: now, purchasePrice: 16200000, purchaseDate: '2019-10-02',
    units: [{ id: 'u_oak', label: 'Main', rent: 165000 }],
  }
  const river: Property = {
    id: 'p_river', name: 'Riverside 4-plex', address: '2290 Riverside Blvd', city: 'Wichita', state: 'KS', zip: '67203',
    type: 'multi', color: '#60a5fa', createdAt: now, purchasePrice: 31000000, purchaseDate: '2023-04-20',
    units: [
      { id: 'u_r1', label: '#1', rent: 89500 },
      { id: 'u_r2', label: '#2', rent: 89500 },
      { id: 'u_r3', label: '#3', rent: 92500 },
      { id: 'u_r4', label: '#4', rent: 89500 },
    ],
  }

  const t0 = today()
  const ym = t0.slice(0, 7)
  // Lease ends are relative to today so the sample always has something coming up.
  const tenants: Tenant[] = [
    { id: 't_dana', propertyId: maple.id, unitId: 'u_maple_a', name: 'Dana Whitfield', email: 'dana@example.com', phone: '(316) 555-0142', leaseStart: addMonths(ym + '-01', -9), leaseEnd: addDays(addMonths(ym + '-01', 3), -1), dueDay: 1, deposit: 115000, notes: 'Has a cat (pet deposit paid). Prefers text.', createdAt: now },
    { id: 't_marcus', propertyId: maple.id, unitId: 'u_maple_b', name: 'Marcus Lee', email: 'marcus.lee@example.com', phone: '(316) 555-0188', leaseStart: addMonths(ym + '-01', -14), leaseEnd: addDays(t0, 40), dueDay: 1, deposit: 109500, notes: '', createdAt: now },
    { id: 't_alvarez', propertyId: oak.id, unitId: 'u_oak', name: 'The Alvarez family', email: 'alvarez.home@example.com', phone: '(316) 555-0107', leaseStart: addMonths(ym + '-01', -17), leaseEnd: addDays(addMonths(ym + '-01', 7), -1), dueDay: 1, deposit: 165000, notes: 'Dog (Biscuit). Mows their own lawn.', createdAt: now },
    { id: 't_okafor', propertyId: river.id, unitId: 'u_r1', name: 'J. Okafor', email: 'j.okafor@example.com', phone: '(316) 555-0161', dueDay: 1, deposit: 89500, notes: 'Month-to-month.', createdAt: now },
    { id: 't_priya', propertyId: river.id, unitId: 'u_r2', name: 'Priya Natarajan', email: 'priya.n@example.com', phone: '(316) 555-0119', leaseStart: addMonths(ym + '-01', -5), leaseEnd: addDays(addMonths(ym + '-01', 7), -1), dueDay: 1, deposit: 89500, notes: '', createdAt: now },
    { id: 't_blake', propertyId: river.id, unitId: 'u_r4', name: 'Tom & Erin Blake', email: 'blakes@example.com', phone: '(316) 555-0175', leaseStart: addMonths(ym + '-01', -11), leaseEnd: addDays(addMonths(ym + '-01', 1), -1), dueDay: 1, deposit: 89500, notes: '', createdAt: now },
    { id: 't_reyes', propertyId: river.id, unitId: 'u_r3', name: 'Sam Reyes', email: '', phone: '', leaseStart: addMonths(ym + '-01', -26), leaseEnd: addDays(addMonths(ym + '-01', -2), -1), moveOut: addDays(addMonths(ym + '-01', -2), -1), depositSettledOn: addDays(addMonths(ym + '-01', -2), 12), dueDay: 1, deposit: 92500, notes: 'Moved out; deposit refunded in full.', createdAt: now - 1 },
  ]
  const tenantOf = (unitId: string) => tenants.find((t) => t.unitId === unitId && !t.moveOut)

  const txs: Transaction[] = []
  let seq = 0
  const add = (t: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>) => {
    seq += 1
    txs.push({ ...t, id: 's_' + seq, createdAt: now - (1000 - seq) * 1000, updatedAt: now })
  }
  const current = months[months.length - 1]
  const todayDay = parseInt(today().slice(8, 10), 10)
  const day = (m: string, d: number) => {
    const dim = daysInMonth(parseInt(m.slice(0, 4), 10), parseInt(m.slice(5, 7), 10))
    const dd = m === current ? Math.min(d, todayDay, dim) : Math.min(d, dim)
    return m + '-' + pad2(dd)
  }

  months.forEach((m, i) => {
    const isCurrent = m === current
    // Rent — every occupied unit, with a straggler now and then.
    for (const p of [maple, oak, river]) {
      for (const u of p.units) {
        if (u.id === 'u_r3') {
          // #3 was occupied by a previous tenant until 3 months ago, then turned over.
          if (i < months.length - 3) add({ date: day(m, 1 + Math.floor(rand() * 4)), propertyId: p.id, unitId: u.id, kind: 'income', categoryId: 'rent', amount: u.rent, payee: 'Sam Reyes', memo: '', account: 'Checking' })
          continue
        }
        const tenant = tenantOf(u.id)
        if (!tenant) continue
        if (isCurrent && u.id === 'u_r4') continue // not paid yet this month
        const late = rand() < 0.12
        add({ date: day(m, late ? 8 + Math.floor(rand() * 6) : 1 + Math.floor(rand() * 4)), propertyId: p.id, unitId: u.id, kind: 'income', categoryId: 'rent', amount: u.rent, payee: tenant.name, memo: late ? 'Paid late' : '', account: 'Checking' })
        if (late) add({ date: day(m, 14), propertyId: p.id, unitId: u.id, kind: 'income', categoryId: 'late_fees', amount: 5000, payee: tenant.name, memo: 'Late fee', account: 'Checking' })
      }
    }
    // Mortgage — interest + principal, monthly.
    add({ date: day(m, 1), propertyId: maple.id, kind: 'expense', categoryId: 'mortgage_interest', amount: 61240 - i * 180, payee: 'Emprise Bank', memo: 'Mortgage interest', account: 'Checking', loanId: 'l_maple' })
    add({ date: day(m, 1), propertyId: maple.id, kind: 'expense', categoryId: 'mortgage_principal', amount: 28760 + i * 180, payee: 'Emprise Bank', memo: 'Mortgage principal', account: 'Checking', loanId: 'l_maple' })
    add({ date: day(m, 1), propertyId: river.id, kind: 'expense', categoryId: 'mortgage_interest', amount: 131500 - i * 210, payee: 'Fidelity Bank', memo: 'Mortgage interest', account: 'Checking', loanId: 'l_river' })
    add({ date: day(m, 1), propertyId: river.id, kind: 'expense', categoryId: 'mortgage_principal', amount: 48500 + i * 210, payee: 'Fidelity Bank', memo: 'Mortgage principal', account: 'Checking', loanId: 'l_river' })
    // Utilities the landlord pays (4-plex water/trash).
    add({ date: day(m, 12), propertyId: river.id, kind: 'expense', categoryId: 'utilities', amount: 21800 + Math.floor(rand() * 6000), payee: 'City of Wichita Water', memo: 'Water & trash', account: 'Credit card' })
    // Lawn care in season, snow in winter.
    const mon = parseInt(m.slice(5, 7), 10)
    if (mon >= 4 && mon <= 10) {
      add({ date: day(m, 20), propertyId: river.id, kind: 'expense', categoryId: 'cleaning_maintenance', amount: 9000, payee: 'GreenEdge Lawn', memo: 'Mowing', account: 'Credit card' })
      add({ date: day(m, 20), propertyId: maple.id, kind: 'expense', categoryId: 'cleaning_maintenance', amount: 6500, payee: 'GreenEdge Lawn', memo: 'Mowing', account: 'Credit card' })
    }
    // Random repairs.
    if (rand() < 0.45) {
      const p = [maple, oak, river][Math.floor(rand() * 3)]
      const jobs: [string, number, string][] = [['Ace Plumbing', 18500, 'Kitchen faucet leak'], ['Home Depot', 4320, 'Door hardware + paint'], ['Reliable HVAC', 24000, 'Furnace service call'], ['Lowe\u2019s', 7680, 'Garbage disposal'], ['Mike\u2019s Appliance', 12900, 'Dryer repair']]
      const j = jobs[Math.floor(rand() * jobs.length)]
      // Contractors get a check; stores go on the card.
      add({ date: day(m, 5 + Math.floor(rand() * 20)), propertyId: p.id, kind: 'expense', categoryId: 'repairs', amount: j[1] + Math.floor(rand() * 3000), payee: j[0], memo: j[2], account: /Depot|Lowe/.test(j[0]) ? 'Credit card' : 'Checking' })
    }
    // Software
    add({ date: day(m, 3), propertyId: river.id, kind: 'expense', categoryId: 'software_fees', amount: 1500, payee: 'PropMan', memo: 'Bookkeeping', account: 'Credit card' })
  })

  // Annual / semiannual items in the window.
  const y = parseInt(current.slice(0, 4), 10)
  const thisYear = (mm: string) => y + '-' + mm
  add({ date: thisYear('01-18'), propertyId: maple.id, kind: 'expense', categoryId: 'insurance', amount: 184000, payee: 'State Farm', memo: 'Annual landlord policy', account: 'Checking' })
  add({ date: thisYear('02-02'), propertyId: oak.id, kind: 'expense', categoryId: 'insurance', amount: 142000, payee: 'State Farm', memo: 'Annual landlord policy', account: 'Checking' })
  add({ date: thisYear('03-11'), propertyId: river.id, kind: 'expense', categoryId: 'insurance', amount: 296000, payee: 'Farmers', memo: 'Annual policy', account: 'Checking' })
  for (const [p, amt] of [[maple, 231400], [oak, 198600], [river, 412800]] as [Property, number][]) {
    add({ date: thisYear('05-10'), propertyId: p.id, kind: 'expense', categoryId: 'taxes', amount: Math.round(amt / 2), payee: 'Sedgwick County Treasurer', memo: 'Property tax (1st half)', account: 'Checking' })
    if (current >= thisYear('11')) add({ date: thisYear('11-05'), propertyId: p.id, kind: 'expense', categoryId: 'taxes', amount: Math.round(amt / 2), payee: 'Sedgwick County Treasurer', memo: 'Property tax (2nd half)', account: 'Checking' })
  }
  add({ date: thisYear('03-18'), propertyId: oak.id, kind: 'expense', categoryId: 'repairs', amount: 215000, payee: 'Ace Plumbing', memo: 'Water heater replacement', account: 'Checking' })
  add({ date: thisYear('02-20'), propertyId: oak.id, kind: 'expense', categoryId: 'legal_professional', amount: 65000, payee: 'Bright & Co CPA', memo: 'Tax prep', account: 'Checking' })
  add({ date: thisYear('06-24'), propertyId: maple.id, kind: 'expense', categoryId: 'capital_improvement', amount: 842000, payee: 'Summit Roofing', memo: 'New roof \u2014 depreciate 27.5 yr', account: 'Checking' })
  add({ date: thisYear('08-14'), propertyId: river.id, kind: 'expense', categoryId: 'advertising', amount: 4900, payee: 'Zillow Rentals', memo: 'Listing #3', account: 'Credit card' })
  add({ date: thisYear('08-30'), propertyId: river.id, kind: 'expense', categoryId: 'cleaning_maintenance', amount: 27500, payee: 'Spotless Turnovers', memo: 'Unit #3 turnover clean', account: 'Credit card' })
  add({ date: thisYear('09-01'), propertyId: river.id, unitId: 'u_r3', kind: 'expense', categoryId: 'deposit_return', amount: 92500, payee: 'Sam Reyes', memo: 'Deposit refund #3', account: 'Checking' })
  add({ date: thisYear('04-02'), propertyId: river.id, kind: 'expense', categoryId: 'supplies', amount: 8650, payee: 'Home Depot', memo: 'Smoke detectors, filters', account: 'Credit card' })
  add({ date: thisYear('07-15'), propertyId: oak.id, kind: 'income', categoryId: 'pet_fees', amount: 3500, payee: 'The Alvarez family', memo: 'Pet rent', account: 'Checking' })
  add({ date: thisYear('10-03'), propertyId: maple.id, kind: 'expense', categoryId: 'licenses', amount: 7500, payee: 'City of Wichita', memo: 'Rental registration', account: 'Checking' })

  const furnaceBill = txs.find((t) => t.payee === 'Reliable HVAC')
  const issues: Issue[] = [
    { id: 'i_dishwasher', propertyId: maple.id, unitId: 'u_maple_b', tenantId: 't_marcus', kind: 'repair', title: 'Dishwasher leaking onto floor', details: 'Water pooling under the door after every cycle. Towels down for now.', priority: 'urgent', status: 'open', reportedOn: addDays(t0, -1), vendor: '', transactionIds: [], notes: [{ at: now - 86400000, text: 'Marcus texted a photo. Told him to stop using it until it\u2019s looked at.' }], createdAt: now - 86400000, updatedAt: now },
    { id: 'i_gutters', propertyId: oak.id, kind: 'repair', title: 'Clean gutters + fix downspout', details: 'Front downspout disconnected at the elbow.', priority: 'normal', status: 'scheduled', reportedOn: addDays(t0, -9), scheduledFor: addDays(t0, 2), vendor: 'GreenEdge Lawn', transactionIds: [], notes: [], createdAt: now, updatedAt: now },
    { id: 'i_noise', propertyId: river.id, unitId: 'u_r2', tenantId: 't_priya', kind: 'complaint', title: 'Noise complaint about #4 (late nights)', details: 'Priya says music after midnight on weekends, 3rd time.', priority: 'normal', status: 'waiting', reportedOn: addDays(t0, -5), vendor: '', transactionIds: [], notes: [{ at: now - 4 * 86400000, text: 'Sent the Blakes a friendly reminder about quiet hours (10pm).' }], createdAt: now, updatedAt: now },
    { id: 'i_turn3', propertyId: river.id, unitId: 'u_r3', kind: 'turnover', title: 'Turn over #3 for new tenant', details: 'Paint bedroom, replace blinds, deep clean.', priority: 'normal', status: 'open', reportedOn: addDays(t0, -20), vendor: 'Spotless Turnovers', transactionIds: [], notes: [], createdAt: now, updatedAt: now },
    ...(furnaceBill ? [{ id: 'i_furnace', propertyId: furnaceBill.propertyId, kind: 'repair' as const, title: 'Furnace not heating', details: 'Igniter replaced.', priority: 'urgent' as const, status: 'done' as const, reportedOn: furnaceBill.date, resolvedOn: furnaceBill.date, vendor: 'Reliable HVAC', transactionIds: [furnaceBill.id], notes: [], createdAt: now, updatedAt: now }] : []),
  ]
  const reminders: Reminder[] = [
    { id: 'r_filters', title: 'Replace furnace filters', propertyId: river.id, due: addDays(t0, -2), repeat: 'quarterly', notes: '16x25x1, four units. Shelf in the garage.', completed: [], createdAt: now },
    { id: 'r_smoke', title: 'Test smoke + CO detectors', due: addDays(t0, 5), repeat: 'semiannual', notes: 'Every unit. Swap 9V batteries while you\u2019re there.', completed: [], createdAt: now },
    { id: 'r_ins', title: 'Insurance renewal — Maple St', propertyId: maple.id, due: addDays(t0, 24), repeat: 'yearly', notes: 'Get a quote from two other carriers first.', completed: [], createdAt: now },
    { id: 'r_tax', title: 'Property tax 1st half due', due: (parseInt(t0.slice(0, 4), 10) + (t0.slice(5, 7) > '05' ? 1 : 0)) + '-05-10', repeat: 'yearly', notes: 'Sedgwick County, all three properties.', completed: [], createdAt: now },
    { id: 'r_winter', title: 'Winterize hose bibs', propertyId: oak.id, due: addDays(t0, 3), repeat: 'yearly', notes: '', completed: [], createdAt: now },
  ]

  return {
    version: 2,
    properties: [maple, oak, river],
    // Balances as of the day before the first sample payment; interest matches the sample's first month.
    loans: [
      { id: 'l_maple', propertyId: maple.id, lender: 'Emprise Bank', payment: 90000, rate: 4.5, balance: 16330667, balanceAsOf: addDays(months[0] + '-01', -1), dueDay: 1, createdAt: now },
      { id: 'l_river', propertyId: river.id, lender: 'Fidelity Bank', payment: 180000, rate: 6.25, balance: 25248000, balanceAsOf: addDays(months[0] + '-01', -1), dueDay: 1, createdAt: now },
    ],
    vendors: [
      { id: 'v_ace', name: 'Ace Plumbing', trade: 'plumber', phone: '(316) 555-0142', email: 'office@aceplumbing.example', notes: 'Ask for Dale. Has the key code for Oak Ave.', aka: ['ACE PLUMBING LLC'], createdAt: now },
      { id: 'v_hvac', name: 'Reliable HVAC', trade: 'hvac', phone: '(316) 555-0177', email: '', notes: 'Furnace tune-ups every October.', w9: true, createdAt: now },
      { id: 'v_mike', name: 'Mike\u2019s Appliance', trade: 'appliance', phone: '(316) 555-0190', email: '', notes: '', createdAt: now },
      { id: 'v_lawn', name: 'GreenEdge Lawn', trade: 'lawn', phone: '(316) 555-0123', email: 'greenedge@example.com', notes: 'Mows Riverside and Maple every other week Apr\u2013Oct.', w9: true, createdAt: now },
      { id: 'v_clean', name: 'Spotless Turnovers', trade: 'cleaning', phone: '(316) 555-0165', email: '', notes: '', createdAt: now },
      { id: 'v_roof', name: 'Summit Roofing', trade: 'roofing', phone: '(316) 555-0111', email: 'bids@summitroofing.example', notes: '10-year workmanship warranty on the Maple roof.', w9: true, createdAt: now },
      { id: 'v_cpa', name: 'Bright & Co CPA', trade: 'accountant', phone: '(316) 555-0108', email: 'tax@brightco.example', notes: '', no1099: true, createdAt: now },
    ],
    tenants,
    transactions: txs.sort((a, b) => (a.date < b.date ? -1 : 1)),
    issues,
    reminders,
    letters: [{
      id: 'lt_priya_welcome', tenantId: 't_priya', kind: 'welcome', via: 'email', sentOn: addDays(addMonths(ym + '-01', -5), -3), createdAt: now,
      subject: 'Welcome to 2290 Riverside Blvd, #2',
      body: 'Welcome home, Priya!\n\nHere\u2019s what you need to know about 2290 Riverside Blvd, #2:\n\n  \u2022 Rent: $895.00, due on the 1st of each month.\n  \u2022 How to pay: Zelle to rent@sampleportfolio.example, or a check to the office.\n  \u2022 Repairs: call or text me at (316) 555-0100.\n\nBest,\nSample Portfolio LLC\n(316) 555-0100',
    }],
    docs: [],
    trips: [
      { id: 'tr_1', date: addDays(t0, -2), propertyId: maple.id, miles: 14, purpose: 'Looked at the leaking dishwasher', createdAt: now },
      { id: 'tr_2', date: addDays(t0, -12), propertyId: oak.id, miles: 22, purpose: 'Supply run and gutter check', createdAt: now },
      { id: 'tr_3', date: addDays(t0, -30), propertyId: river.id, miles: 18, purpose: 'Showing', createdAt: now },
    ],
    settings: { businessName: 'Sample Portfolio LLC', contactPhone: '(316) 555-0100', payInstructions: 'Zelle to rent@sampleportfolio.example, or a check to the office.', accounts: ['Checking', 'Credit card', 'Cash'], lastPropertyId: maple.id, lastAccount: 'Checking', graceDays: 5, lateFee: { mode: 'flat', value: 5000 }, depositReturnDays: 30 },
  }
}
