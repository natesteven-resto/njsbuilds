// Bank import checks. Run from the repo root: npx tsx app/propman/_docs/bank-test.mts
import { parseCSV, guessColumns, readLines, merchantKey, prettyPayee, suggest, parseAmount, parseBankDate } from '../_lib/bank'
import { buildSample } from '../_lib/sample'
import { loanBalance, splitPayment, splitTransactions } from '../_lib/loans'
let pass = 0, fail = 0
const check = (n: string, ok: boolean, x: unknown = '') => { if (ok) pass++; else fail++; console.log((ok ? '  ok   ' : '  FAIL ') + n + (ok ? '' : ' :: ' + JSON.stringify(x))) }

const chase = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,11/28/2026,"POS DEBIT HOME DEPOT #6512 AUSTIN TX",-84.12,DEBIT_CARD,5000.00,,
CREDIT,11/03/2026,"Zelle payment from MARIA GARCIA Conf# a8b7c6",1150.00,QUICKPAY_CREDIT,5084.12,,
DEBIT,11/15/2026,"CITY OF AUSTIN UTILITIES PPD ID: 1234567",-62.40,ACH_DEBIT,3934.12,,
`
const cap1 = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-11-20,2026-11-21,1234,LOWES #1234,Merchandise,45.10,
2026-11-22,2026-11-23,1234,CAPITAL ONE AUTOPAY PYMT,Payment/Credit,,500.00
`
const amex = `Date,Description,Amount
11/02/2026,STATE FARM INSURANCE 800-956-6310 IL,120.00
11/05/2026,HOME DEPOT 6512,33.20
11/09/2026,NETFLIX.COM,15.49
11/10/2026,AMAZON MKTPLACE PMTS,22.10
11/12/2026,PAYMENT THANK YOU,-500.00
`
const wells = `"11/30/2026","-25.00","*","","PURCHASE AUTHORIZED ON 11/29 ACE HARDWARE S386 AUSTIN TX CARD 1234"
"11/01/2026","1095.00","*","","MOBILE DEPOSIT : REF NUMBER :123456"
`
const bofa = `Description,,Summary Amt.
Beginning balance as of 11/01/2026,,"1,000.00"

Date,Description,Amount,Running Bal.
11/01/2026,Beginning balance as of 11/01/2026,,"1,000.00"
11/04/2026,"STATE FARM RO 27 DES:CPC-CLIENT ID:1234 INDN:NATE","-1,210.00","-210.00"
`
for (const [name, csv, exp] of [['chase', chase, 3], ['cap1', cap1, 2], ['amex', amex, 5], ['wells', wells, 2], ['bofa', bofa, 1]] as const) {
  const rows = parseCSV(csv); const map = guessColumns(rows)
  check(name + ' columns found', !!map, rows[0])
  if (!map) continue
  const { lines } = readLines(rows, map)
  check(name + ' reads ' + exp + ' lines', lines.length === exp, lines)
  console.log('       ', lines.map((l) => `${l.date} ${l.kind === 'income' ? '+' : '-'}${l.amount / 100} ${prettyPayee(l.text)} [${merchantKey(l.text)}]`).join('\n        '))
}
const am = readLines(parseCSV(amex), guessColumns(parseCSV(amex))!).lines
check('amex: charges are money out (flip)', am[0].kind === 'expense' && am[4].kind === 'income', am.map((l) => l.kind))
const c1 = readLines(parseCSV(cap1), guessColumns(parseCSV(cap1))!).lines
check('capital one debit = out, credit = in', c1[0].kind === 'expense' && c1[1].kind === 'income')
check('amounts', parseAmount('(12.50)') === -1250 && parseAmount('$1,234.56') === 123456 && parseAmount('12.00-') === -1200 && parseAmount('abc') === null)
check('dates', parseBankDate('1/2/26') === '2026-01-02' && parseBankDate('2026-11-03') === '2026-11-03' && parseBankDate('Nov 3, 2026') === '2026-11-03' && parseBankDate('20261103') === '2026-11-03')
check('same merchant, different store number → same key', merchantKey('POS DEBIT HOME DEPOT #6512 AUSTIN TX') === merchantKey('HOME DEPOT #0441 AUSTIN TX'))
check('zelle payee is the person', prettyPayee('Zelle payment from MARIA GARCIA Conf# a8b7c6') === 'Maria Garcia', prettyPayee('Zelle payment from MARIA GARCIA Conf# a8b7c6'))

// Matching against the sample portfolio
const db = buildSample()
const t = db.tenants.find((x) => !x.moveOut)!
const u = db.properties.find((p) => p.id === t.propertyId)!.units.find((x) => x.id === t.unitId)!
const someTx = db.transactions.find((x) => x.kind === 'expense' && x.payee && !x.loanId)!
const lines = [
  { n: 0, date: '2026-12-15', text: 'Zelle payment from ' + t.name.toUpperCase() + ' Conf# zz', kind: 'income' as const, amount: 99999 },
  { n: 1, date: '2026-12-15', text: 'POS ' + someTx.payee.toUpperCase() + ' #999', kind: 'expense' as const, amount: 123457 },
  { n: 2, date: someTx.date, text: 'whatever', kind: 'expense' as const, amount: someTx.amount },
  { n: 3, date: '2026-12-15', text: 'MOBILE DEPOSIT REF 1', kind: 'income' as const, amount: u.rent },
  { n: 4, date: '2026-12-15', text: 'STARBUCKS 123', kind: 'expense' as const, amount: 545 },
]
const s = suggest(lines, db)
check('tenant name → rent for their unit', s[0].source === 'tenant' && s[0].categoryId === 'rent' && s[0].unitId === t.unitId, s[0])
check('known payee → learned category', s[1].source === 'history' && db.transactions.some((x) => x.payee === someTx.payee && x.categoryId === s[1].categoryId), { s: s[1], payee: someTx.payee })
check('same amount near same date → duplicate, skipped', s[2].source === 'duplicate' && s[2].skip, s[2])
console.log('        rent guess:', s[3].source, s[3].why)
check('unknown → needs you', s[4].source === 'none' && !s[4].categoryId, s[4])
db.settings.bankRules = [{ key: 'expense:starbucks', skip: true }]
check('skip rule', suggest(lines, db)[4].skip && suggest(lines, db)[4].source === 'rule')

// Mortgages
{
  const db2 = buildSample()
  const loan = db2.loans.find((l) => l.id === 'l_maple')!
  const lastPaid = db2.transactions.filter((t) => t.loanId === loan.id).map((t) => t.date).sort().pop()!
  const ml = [
    { n: 0, date: '2027-03-01', text: 'EMPRISE BANK MTG PMT 0012345', kind: 'expense' as const, amount: loan.payment },
    { n: 1, date: lastPaid, text: 'EMPRISE BANK MTG PMT 0012345', kind: 'expense' as const, amount: loan.payment },
  ]
  const ms = suggest(ml, db2)
  check('a bank line equal to the mortgage payment is matched to the loan', ms[0].loanId === loan.id && ms[0].propertyId === loan.propertyId, ms[0])
  check('an already-recorded split payment (several rows) is spotted as a duplicate', ms[1].source === 'duplicate', ms[1])
  const bal = loanBalance(db2, loan)
  const sp = splitPayment(db2, loan, loan.payment, '2027-03-01')
  check('split adds up to the payment', sp.interest + sp.principal + sp.taxes + sp.insurance === loan.payment, sp)
  check('interest is a month of the rate on the balance', sp.interest === Math.round(bal * loan.rate / 1200), { sp, bal })
  const esc = { ...loan, escrowTaxes: 15000, escrowInsurance: 8000 }
  const se = splitPayment(db2, esc, loan.payment + 23000, '2027-03-01')
  check('escrow comes off first, then interest and principal', se.taxes === 15000 && se.insurance === 8000 && se.interest === sp.interest && se.principal === sp.principal, se)
  const extra = splitPayment(db2, loan, loan.payment + 50000, '2027-03-01')
  check('extra paid goes to principal', extra.principal === sp.principal + 50000 && extra.interest === sp.interest)
  const rows = splitTransactions(loan, sp, { date: '2027-03-01', account: 'Checking' })
  check('split books interest and principal rows tagged to the loan', rows.length === 2 && rows.every((r) => r.loanId === loan.id) && rows.some((r) => r.categoryId === 'mortgage_interest'))
  db2.transactions.push(...rows.map((r, i) => ({ ...r, id: 'n' + i, createdAt: 0, updatedAt: 0 })))
  check('principal paid lowers the balance', loanBalance(db2, loan) === bal - sp.principal)
  const next = splitPayment(db2, loan, loan.payment, '2027-04-01')
  check('next month: a little less interest, a little more principal', next.interest < sp.interest && next.principal > sp.principal, { sp, next })
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
