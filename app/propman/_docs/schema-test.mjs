// Runs the PropMan schema in PGlite (in-memory Postgres) with a minimal Supabase auth/storage stand-in,
// and checks who can see what: landlord isolation, anonymous access, the tenant portal, and claim abuse.
//
// Run it outside the repo so PGlite isn't added to the site's dependencies:
//   mkdir -p /tmp/propman-schema-test && cd /tmp/propman-schema-test && npm i @electric-sql/pglite
//   cp <repo>/app/propman/_docs/schema-test.mjs . && node schema-test.mjs <repo>/app/propman/_docs/supabase-schema.sql
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const schemaPath = process.argv[2]
const db = new PGlite()

const STUB = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage on all sequences in schema storage to authenticated;
grant usage on schema public to anon, authenticated;
`

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const T = '00000000-0000-0000-0000-00000000000c' // tenant, confirmed
const X = '00000000-0000-0000-0000-00000000000d' // attacker with unconfirmed email of tenant 2
const O = '00000000-0000-0000-0000-00000000000e' // former tenant

let pass = 0, fail = 0
function check(name, ok, extra = '') {
  if (ok) { pass++; console.log('  ok   ' + name) } else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')) }
}

async function as(uid, email, fn) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [uid ?? '', JSON.stringify(uid ? { sub: uid, email } : {})])
  await db.exec(uid ? 'set role authenticated' : 'set role anon')
  try { return await fn() } finally { await db.exec('reset role') }
}
async function rows(sql, params = []) { return (await db.query(sql, params)).rows }
async function fails(sql, params = []) {
  try { await db.query(sql, params); return null } catch (e) { return e.message }
}

await db.exec(STUB)
try { await db.exec(readFileSync(schemaPath, "utf8")) } catch (e) { console.log("SCHEMA ERROR:", e.message, e.position ?? ""); process.exit(1) }
console.log('schema loaded')

await db.query(`insert into auth.users values
  ($1, 'a@landlord.test', now()), ($2, 'b@landlord.test', now()),
  ($3, 'tenant1@test', now()), ($4, 'tenant2@test', null), ($5, 'gone@test', now())`, [A, B, T, X, O])

// Landlord A sets up books.
await as(A, 'a@landlord.test', async () => {
  await db.exec(`
    insert into books (id, owner_id, business_name) values ('bookA', auth.uid(), 'A Rentals');
    insert into properties (id, book_id, name, purchase_price) values ('pA', 'bookA', 'Maple Duplex', 18500000);
    insert into units (id, book_id, property_id, label, rent) values ('uA1', 'bookA', 'pA', 'Unit A', 115000), ('uA2', 'bookA', 'pA', 'Unit B', 109500);
    insert into tenants (id, book_id, property_id, unit_id, name, email) values
      ('t1', 'bookA', 'pA', 'uA1', 'Tenant One', 'Tenant1@test'),
      ('t2', 'bookA', 'pA', 'uA2', 'Tenant Two', 'tenant2@test');
    insert into tenants (id, book_id, property_id, unit_id, name, email, move_out) values
      ('t0', 'bookA', 'pA', 'uA1', 'Old Tenant', 'gone@test', '2020-01-01');
    insert into transactions (id, book_id, property_id, unit_id, date, kind, category_id, amount, payee) values
      ('x1', 'bookA', 'pA', 'uA1', current_date, 'income', 'rent', 115000, 'Tenant One'),
      ('x2', 'bookA', 'pA', 'uA2', current_date, 'income', 'rent', 109500, 'Tenant Two'),
      ('x3', 'bookA', 'pA', null, current_date, 'expense', 'repairs', 20000, 'Plumber');
    insert into loans (id, book_id, property_id, lender, payment, rate, balance, balance_as_of) values ('lA', 'bookA', 'pA', 'Emprise Bank', 90000, 4.5, 16000000, current_date);
    insert into vendors (id, book_id, name, trade, phone) values ('vA', 'bookA', 'Ace Plumbing', 'plumber', '316-555-0100');
    insert into letters (id, book_id, tenant_id, kind, subject, body, via) values ('lt1', 'bookA', 't1', 'late', 'Rent reminder', 'Hi Tenant', 'email');
    insert into issues (id, book_id, property_id, unit_id, tenant_id, title) values
      ('i1', 'bookA', 'pA', 'uA1', 't1', 'Leaky faucet'), ('i2', 'bookA', 'pA', 'uA2', 't2', 'Noise');
    insert into issue_notes (issue_id, book_id, internal, text) values
      ('i1', 'bookA', true, 'INTERNAL: tenant is difficult'), ('i1', 'bookA', false, 'Plumber coming Tuesday');
  `)
  check('landlord A reads own properties', (await rows('select * from properties')).length === 1)
})

console.log('landlord isolation')
await as(B, 'b@landlord.test', async () => {
  await db.exec(`insert into books (id, owner_id) values ('bookB', auth.uid())`)
  for (const t of ['properties', 'units', 'loans', 'vendors', 'tenants', 'transactions', 'issues', 'issue_notes', 'letters']) {
    check('B sees none of A’s ' + t, (await rows('select * from ' + t)).length === 0)
  }
  check('B cannot create a books row for A', !!(await fails(`insert into books (id, owner_id) values ('evil', $1)`, [A])))
  check('B cannot write into A’s book', !!(await fails(`insert into properties (id, book_id, name) values ('pEvil', 'bookA', 'x')`)))
  check('B cannot attach a unit to A’s property', !!(await fails(`insert into units (id, book_id, property_id, label) values ('uEvil', 'bookB', 'pA', 'x')`)))
  await db.exec(`insert into properties (id, book_id, name) values ('pB', 'bookB', 'B House'); insert into units (id, book_id, property_id, label) values ('uB', 'bookB', 'pB', 'Main')`)
  check('B cannot make a tenant on A’s unit', !!(await fails(`insert into tenants (id, book_id, property_id, unit_id, name, email) values ('tEvil', 'bookB', 'pB', 'uA1', 'me', 'b@landlord.test')`)))
  check('B cannot make a tenant whose unit is in another property', !!(await fails(`insert into tenants (id, book_id, property_id, unit_id, name) values ('tEvil2', 'bookB', 'pB', 'uB', 'x'); update tenants set unit_id = 'uA1' where id = 'tEvil2'`)))
  check('B cannot put a loan on A’s property', !!(await fails(`insert into loans (id, book_id, property_id, payment, rate, balance_as_of) values ('lEvil', 'bookB', 'pA', 1, 1, current_date)`)))
  check('B cannot link a payment to A’s loan', !!(await fails(`insert into transactions (id, book_id, property_id, loan_id, date, kind, category_id, amount) values ('xL', 'bookB', 'pB', 'lA', current_date, 'expense', 'mortgage_interest', 1)`)))
  check('B cannot link a transaction to A’s issue', !!(await fails(`insert into transactions (id, book_id, property_id, issue_id, date, kind, category_id, amount) values ('xEvil', 'bookB', 'pB', 'i1', current_date, 'expense', 'repairs', 1)`)))
  check('B cannot file a letter on A’s tenant', !!(await fails(`insert into letters (id, book_id, tenant_id, kind) values ('ltEvil', 'bookB', 't1', 'note')`)))
  check('B cannot rename A’s vendor', (await db.query(`update vendors set name = 'x' where id = 'vA'`)).affectedRows === 0)
  check('B cannot update A’s transactions', (await db.query(`update transactions set amount = 1 where id = 'x1'`)).affectedRows === 0)
  check('B cannot delete A’s tenants', (await db.query(`delete from tenants where id = 't1'`)).affectedRows === 0)
  check('B cannot store files in A’s folder', !!(await fails(`insert into storage.objects (bucket_id, name) values ('propman', 'bookA/receipt.jpg')`)))
  check('B can store files in own folder', !(await fails(`insert into storage.objects (bucket_id, name) values ('propman', 'bookB/receipt.jpg')`)))
  check('B portal_home is empty', (await rows('select * from portal_home()')).length === 0)
})

console.log('anonymous')
await as(null, null, async () => {
  check('anon cannot read books', !!(await fails('select * from books')))
  check('anon cannot read tenants', !!(await fails('select * from tenants')))
  check('anon cannot read loans', !!(await fails('select * from loans')))
  check('anon cannot read letters', !!(await fails('select * from letters')))
  check('anon cannot read vendors', !!(await fails('select * from vendors')))
  check('anon cannot call portal_home', !!(await fails('select * from portal_home()')))
})

console.log('tenant portal')
await as(T, 'tenant1@test', async () => {
  check('tenant has no direct table access', !!(await fails('select * from properties')) || (await rows('select * from properties')).length === 0)
  check('tenant sees no letters table rows', !!(await fails('select * from letters')) || (await rows('select * from letters')).length === 0)
  check('tenant sees no vendors', !!(await fails('select * from vendors')) || (await rows('select * from vendors')).length === 0)
  check('tenant sees no loans', !!(await fails('select * from loans')) || (await rows('select * from loans')).length === 0)
  check('tenant sees no transactions', !!(await fails('select * from transactions')) || (await rows('select * from transactions')).length === 0)
  check('portal_home empty before claim', (await rows('select * from portal_home()')).length === 0)
  const claimed = (await rows('select portal_claim() as n'))[0].n
  check('claim links exactly the current tenancy (case-insensitive email)', claimed === 1, 'claimed ' + claimed)
  const home = await rows('select * from portal_home()')
  check('portal_home returns 1 row', home.length === 1)
  check('portal_home has rent and paid this month', home[0]?.rent == 115000 && home[0]?.paid_this_month == 115000, JSON.stringify(home[0]))
  check('portal_home exposes no purchase price', home[0] && !('purchase_price' in home[0]))
  const pay = await rows(`select * from portal_payments('t1')`)
  check('portal_payments shows only own unit’s money in', pay.length === 1 && pay[0].id === 'x1', JSON.stringify(pay))
  check('portal_payments for someone else is empty', (await rows(`select * from portal_payments('t2')`)).length === 0)
  const iss = await rows(`select * from portal_issues('t1')`)
  check('portal_issues returns own issue', iss.length === 1 && iss[0].id === 'i1')
  const notes = iss[0]?.notes ?? []
  check('internal landlord notes hidden', notes.length === 1 && !JSON.stringify(notes).includes('INTERNAL'), JSON.stringify(notes))
  check('portal_issues for someone else is empty', (await rows(`select * from portal_issues('t2')`)).length === 0)
  const newId = (await rows(`select portal_open_issue('t1', 'Fridge not cold', 'Since last night', 'repair', true) as id`))[0].id
  check('tenant can open a request', !!newId)
  check('tenant cannot open a request on another tenancy', !!(await fails(`select portal_open_issue('t2', 'x', '')`)))
  check('tenant can add a note to own issue', !(await fails(`select portal_add_note('i1', 'Thanks!')`)))
  check('tenant cannot add a note to another’s issue', !!(await fails(`select portal_add_note('i2', 'hi')`)))
  check('tenant cannot insert issues directly', !!(await fails(`insert into issues (id, book_id, property_id, title) values ('z', 'bookA', 'pA', 'x')`)))
  check('tenant cannot update own tenant row', !!(await fails(`update tenants set deposit = 0 where id = 't1'`)) || (await db.query(`update tenants set deposit = 0 where id = 't1'`)).affectedRows === 0)
  check('tenant cannot read storage', (await rows(`select * from storage.objects`)).length === 0)
  for (let i = 0; i < 9; i++) await db.query(`select portal_open_issue('t1', 'spam', '')`)
  check('rate limit stops the 11th request in a day', !!(await fails(`select portal_open_issue('t1', 'spam', '')`)))
})

await as(A, 'a@landlord.test', async () => {
  const r = await rows(`select opened_by, priority, status, unit_id from issues where title = 'Fridge not cold'`)
  check('landlord sees the tenant request as open + urgent for that unit', r.length === 1 && r[0].opened_by === 'tenant' && r[0].priority === 'urgent' && r[0].unit_id === 'uA1', JSON.stringify(r))
  const n = await rows(`select author, internal from issue_notes where issue_id = 'i1' and author = 'tenant'`)
  check('landlord sees the tenant note', n.length === 1 && n[0].internal === false)
})

console.log('late fees in the portal')
{
  // Grace 0 → rent is late after the 1st. Tenant One paid today, so after the 1st that payment was late.
  const lateToday = new Date().getDate() > 1
  await as(A, 'a@landlord.test', async () => { await db.exec(`update books set late_fee_mode = 'flat', late_fee_value = 5000, grace_days = 0 where id = 'bookA'`) })
  await as(T, 'tenant1@test', async () => {
    const h = (await rows('select late_fee, paid_this_month from portal_home()'))[0]
    check('portal adds the flat late fee when rent came in after the grace period', Number(h.late_fee) === (lateToday ? 5000 : 0), JSON.stringify(h))
  })
  await as(A, 'a@landlord.test', async () => { await db.exec(`update books set late_fee_mode = 'percent', late_fee_value = 10 where id = 'bookA'`) })
  await as(T, 'tenant1@test', async () => {
    check('percent late fee is a share of rent', Number((await rows('select late_fee from portal_home()'))[0].late_fee) === (lateToday ? 11500 : 0))
  })
  await as(A, 'a@landlord.test', async () => { await db.exec(`update tenants set fees_waived = array[to_char(current_date, 'YYYY-MM')] where id = 't1'`) })
  await as(T, 'tenant1@test', async () => {
    check('a waived month has no fee', Number((await rows('select late_fee from portal_home()'))[0].late_fee) === 0)
  })
  await as(A, 'a@landlord.test', async () => {
    await db.exec(`update books set late_fee_mode = 'none', grace_days = 5 where id = 'bookA'; update tenants set fees_waived = '{}' where id = 't1'`)
    // A payment on Tenant One's unit but tagged to another tenant (e.g. a past tenant's deposit refund owed).
    await db.exec(`insert into transactions (id, book_id, property_id, unit_id, tenant_id, date, kind, category_id, amount) values ('x9', 'bookA', 'pA', 'uA1', 't0', current_date, 'income', 'rent', 777)`)
  })
  await as(T, 'tenant1@test', async () => {
    const pay = await rows(`select id from portal_payments('t1')`)
    check('a payment tagged to another tenant stays out of this tenant’s history', !pay.some((x) => x.id === 'x9'), JSON.stringify(pay))
    check('and out of their balance', Number((await rows('select paid_this_month from portal_home()'))[0].paid_this_month) === 115000)
  })
  await as(B, 'b@landlord.test', async () => {
    check('B cannot tag a transaction to A’s tenant', !!(await fails(`insert into transactions (id, book_id, property_id, tenant_id, date, kind, category_id, amount) values ('xE2', 'bookB', 'pB', 't1', current_date, 'income', 'rent', 1)`)))
  })
}

console.log('claim abuse')
await as(X, 'tenant2@test', async () => {
  check('unconfirmed email cannot claim a tenancy', (await rows('select portal_claim() as n'))[0].n === 0)
  check('and sees nothing', (await rows('select * from portal_home()')).length === 0)
})
await as(O, 'gone@test', async () => {
  check('moved-out tenant cannot claim', (await rows('select portal_claim() as n'))[0].n === 0)
})
await as(B, 'tenant1@test', async () => {
  // A JWT email claim that doesn't match the confirmed auth email must not work.
  check('JWT email that differs from the confirmed account email cannot claim', (await rows('select portal_claim() as n'))[0].n === 0)
})

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
