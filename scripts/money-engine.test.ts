// Run: node --import ./scripts/money-ts-resolve.mjs --test scripts/money-engine.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node's native TypeScript runner requires the explicit .ts extension.
import { analyze } from '../lib/money/analyze.ts'
// @ts-expect-error see above
import { ownerState } from '../lib/money/config.ts'
// @ts-expect-error see above
import { open, seal } from '../lib/money/crypto.ts'
// @ts-expect-error see above
import { computeCashflow } from '../lib/money/cashflow.ts'
// @ts-expect-error see above
import { buildDebtPlan, issuerMinimum, simulate } from '../lib/money/debt.ts'
// @ts-expect-error see above
import { demoSnapshot } from '../lib/money/demo.ts'
// @ts-expect-error see above
import { buildFacts } from '../lib/money/facts.ts'
// @ts-expect-error see above
import { detectStreams } from '../lib/money/recurring.ts'
// @ts-expect-error see above
import { addMonths, merchantKey } from '../lib/money/util.ts'

const AS_OF = '2026-12-28'
type AnyTxn = Record<string, unknown>
const txn = (id: string, date: string, amount: number, merchant: string, category: string): AnyTxn => ({
  id, accountId: 'a', date, amount, name: merchant.toUpperCase(), merchant, merchantKey: merchantKey(merchant),
  category, categorySource: 'auto', pending: false, note: null,
})
const debt = (id: string, balance: number, apr: number, minPayment: number) => ({
  id, name: id, kind: 'card' as const, balance, apr, minPayment, minEstimated: false, aprAssumed: false, promoApr: null, promoEnds: null,
})

test('merchant keys ignore bank noise', () => {
  assert.equal(merchantKey('SQ *MIDWEST COFFEE #1234'), merchantKey('Midwest Coffee'))
  assert.equal(merchantKey('NETFLIX.COM'), 'netflix')
  assert.notEqual(merchantKey('Apple Music'), merchantKey('iCloud'))
})

test('a single debt pays off in the closed-form number of months', () => {
  // $1,000 at 12% paying $100: 11 payments, about $60 of interest.
  const r = simulate([debt('a', 1000, 12, 25)], 100, 'avalanche', AS_OF)
  assert.equal(r.feasible, true)
  assert.equal(r.months, 11)
  assert.ok(Math.abs(r.totalInterest - 59.86) < 1, `interest ${r.totalInterest}`)
  assert.ok(Math.abs(r.totalPaid - (1000 + r.totalInterest)) < 0.02)
  assert.equal(r.debtFreeDate, addMonths(AS_OF, 11))
})

test('avalanche never costs more interest than snowball', () => {
  const debts = [debt('big', 9000, 29.99, 250), debt('small', 800, 12, 30), debt('mid', 4000, 21, 110)]
  const plan = buildDebtPlan(debts, 500, AS_OF)
  assert.ok(plan.avalanche.totalInterest <= plan.snowball.totalInterest + 0.01)
  assert.ok(plan.recommended.totalInterest <= plan.snowball.totalInterest + 25)
  assert.equal(plan.avalanche.order[plan.avalanche.order.length - 1].month, plan.avalanche.months)
})

test('a payment below the interest never finishes, and is reported that way', () => {
  const r = simulate([debt('a', 10000, 30, 100)], 100, 'avalanche', AS_OF)
  assert.equal(r.feasible, false)
})

test('minimum-only is far slower than a fixed payment', () => {
  const debts = [debt('a', 8000, 26, issuerMinimum(8000, 26))]
  const plan = buildDebtPlan(debts, 0, AS_OF)
  assert.ok(plan.minimumOnly.months > plan.avalanche.months * 2)
  assert.ok(plan.minimumOnly.totalInterest > plan.avalanche.totalInterest)
})

test('more money always means sooner and cheaper', () => {
  const debts = [debt('a', 12000, 27, 380), debt('b', 5000, 22, 150)]
  let prevMonths = Infinity, prevInterest = Infinity
  for (const extra of [0, 100, 300, 800, 2000]) {
    const r = buildDebtPlan(debts, extra, AS_OF).recommended
    assert.ok(r.months <= prevMonths)
    assert.ok(r.totalInterest <= prevInterest + 0.01)
    prevMonths = r.months; prevInterest = r.totalInterest
  }
})

test('recurring detection: monthly subscription, price rise, and no false positive', () => {
  const t: AnyTxn[] = []
  for (let k = 0; k < 6; k++) t.push(txn(`n${k}`, addMonths('2026-12-20', -k), k < 2 ? 22.99 : 19.99, 'Netflix', 'subscriptions'))
  for (const [i, d] of ['2026-12-03', '2026-12-09', '2026-11-28', '2026-11-02', '2026-10-19'].entries()) t.push(txn(`a${i}`, d, 20 + i * 17.3, 'Amazon', 'shopping'))
  const streams = detectStreams(t as never, [], AS_OF)
  assert.equal(streams.length, 1)
  const s = streams[0]
  assert.equal(s.cadence, 'monthly')
  assert.equal(s.amount, 22.99)
  assert.equal(s.count, 6)
  assert.deepEqual(s.priceChange, { from: 19.99, to: 22.99, date: addMonths('2026-12-20', -1) })
  assert.equal(s.active, true)
})

test('cash flow excludes card payments and transfers, nets refunds', () => {
  const t = [
    txn('1', '2026-11-01', -5000, 'Payroll', 'income'),
    txn('2', '2026-11-05', 400, 'Kroger', 'groceries'),
    txn('3', '2026-11-06', -50, 'Kroger', 'groceries'),
    txn('4', '2026-11-10', 900, 'Card Payment', 'cc_payment'),
    txn('5', '2026-11-12', 300, 'Transfer', 'transfer'),
    txn('6', '2026-11-20', 80, 'Interest Charge', 'interest'),
  ]
  const cf = computeCashflow(t as never, AS_OF)
  const nov = cf.months.find((m: { month: string }) => m.month === '2026-11')
  assert.ok(nov)
  assert.equal(nov.income, 5000)
  assert.equal(nov.spend, 430)
  assert.equal(cf.avg.coreSpend, 350)
})

test('sample household: the whole analysis hangs together', () => {
  const snap = demoSnapshot(AS_OF)
  const a = analyze(snap)
  assert.ok(a.cardDebt > 30000 && a.cardDebt < 36000)
  assert.equal(a.cashflow.basis, 3)
  assert.ok(a.cashflow.avg.income > 10000, `income ${a.cashflow.avg.income}`)
  assert.ok(a.streams.filter((s: { kind: string; active: boolean }) => s.kind === 'subscription' && s.active).length >= 18)
  assert.ok(a.streams.some((s: { kind: string }) => s.kind === 'income'))
  assert.equal(a.leaks.leaks[0].kind, 'interest')
  assert.ok(a.debtPlan.recommended.feasible)
  assert.ok(a.debtPlan.recommended.months <= a.debtPlanNow.recommended.months)
  assert.ok(a.openReviews.length >= 4)
  // Every dollar of income is assigned: the plan lines add up to income.
  const assigned = a.plan.lines.reduce((s: number, l: { target: number }) => s + l.target, 0)
  assert.ok(Math.abs(assigned - a.plan.income) < 1, `assigned ${assigned} vs income ${a.plan.income}`)
})

test('bank tokens: sealed value round-trips, and a tampered or wrong-key value is refused', () => {
  process.env.MONEY_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
  const sealed = seal('access-sandbox-example-token')
  assert.notEqual(sealed, 'access-sandbox-example-token')
  assert.ok(!sealed.includes('access-sandbox'))
  assert.equal(open(sealed), 'access-sandbox-example-token')
  assert.notEqual(seal('access-sandbox-example-token'), sealed, 'a fresh nonce every time')
  const parts = sealed.split('.')
  parts[3] = Buffer.from('tampered-body').toString('base64')
  assert.throws(() => open(parts.join('.')))
  process.env.MONEY_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64')
  assert.throws(() => open(sealed))
  delete process.env.MONEY_ENCRYPTION_KEY
})

test('the AI fact sheet carries no emails, internal ids or full account numbers', () => {
  const snap = demoSnapshot('2026-12-28')
  snap.profile.reportEmail = 'owner@example.com'
  const text = JSON.stringify(buildFacts(analyze(snap), snap))
  assert.ok(!text.includes('owner@example.com'))
  assert.ok(!/@[a-z0-9-]+\.[a-z]{2,}/i.test(text), 'no email-shaped strings')
  assert.ok(!/access[-_ ]?token|"accountId"|"id"/i.test(text), 'no internal ids or bank tokens')
  assert.ok(!/\d{8,}/.test(text), 'nothing shaped like a full account number')
  // The sample data pays a person by Venmo; the audit hears about the payment, not the person.
  assert.ok(snap.transactions.some((t: { merchant: string }) => t.merchant === 'Venmo J Hartman'))
  assert.ok(!text.includes('Hartman'), 'person-to-person names are dropped')
  assert.ok(text.includes('Venmo payment'))
  process.env.MONEY_REDACT = 'Kroger, Chewy'
  const redacted = JSON.stringify(buildFacts(analyze(snap), snap))
  delete process.env.MONEY_REDACT
  assert.ok(text.includes('Kroger') && !redacted.includes('Kroger') && !redacted.includes('Chewy'))
})

test('only the confirmed owner gets in, and an authenticator cannot be skipped', () => {
  const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`
  const owner = { email: 'Owner@Example.com', email_confirmed_at: '2026-01-01T00:00:00Z', factors: [] as { status: string }[] }
  const withApp = { ...owner, factors: [{ status: 'verified' }] }
  const me = 'owner@example.com'

  assert.equal(ownerState(null, token({ aal: 'aal1' }), me), 'signed_out')
  assert.equal(ownerState(owner, '', me), 'signed_out')
  assert.equal(ownerState({ ...owner, email: 'someone@example.com' }, token({ aal: 'aal2' }), me), 'not_owner')
  assert.equal(ownerState({ ...owner, email_confirmed_at: null }, token({ aal: 'aal2' }), me), 'not_owner', 'an unconfirmed address proves nothing')
  assert.equal(ownerState(owner, token({ aal: 'aal1' }), me), 'ok')
  assert.equal(ownerState({ ...owner, factors: [{ status: 'unverified' }] }, token({ aal: 'aal1' }), me), 'ok', 'a half-finished setup does not lock the owner out')
  assert.equal(ownerState(withApp, token({ aal: 'aal1' }), me), 'needs_code')
  assert.equal(ownerState(withApp, token({}), me), 'needs_code')
  assert.equal(ownerState(withApp, 'not-a-token', me), 'needs_code', 'unreadable means not verified')
  assert.equal(ownerState(withApp, token({ aal: 'aal2' }), me), 'ok')
})
