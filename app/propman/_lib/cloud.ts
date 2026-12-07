'use client'

// Cloud sync for a landlord's books (Supabase). The app keeps working against the in-memory store;
// this module loads the account's books into it, then pushes every change as row upserts/deletes.
// Row level security on the server is what actually protects the data; nothing here is trusted.

import { createBrowserClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { getPropManConfig } from '@/lib/propman-config'
import { startFileSync, stopFileSync } from './filesync'
import { applyFromCloud, enterCloud, getDB, leaveCloud, readCloudCache, setReadOnly } from './store'
import { emptyDB, type BankRule, type DB, type Doc, type DocRead, type ForecastSettings, type LateFee, type Issue, type IssueNote, type Loan, type Property, type Reminder, type Tenant, type Transaction, type Trip, type Vendor, type Letter } from './types'

// ── Client ──────────────────────────────────────────────────────

let client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient | null {
  if (client) return client
  const cfg = getPropManConfig()
  if (!cfg) return null
  client = createBrowserClient(cfg.url, cfg.anonKey)
  return client
}

export function cloudConfigured(): boolean {
  return getPropManConfig() !== null
}

// ── Status (tiny external store for the UI) ─────────────────────

export type CloudState = 'off' | 'checking' | 'signed-out' | 'no-books' | 'tenant' | 'synced' | 'saving' | 'error'
/** owner: your own company. editor / viewer: a company someone shared with you. */
export type CompanyRole = 'owner' | 'editor' | 'viewer'
export interface Company { id: string; name: string; role: CompanyRole }
export interface CloudStatus { state: CloudState; email?: string; userId?: string; bookId?: string; role?: CompanyRole; companies?: Company[]; error?: string }

let status: CloudStatus = { state: 'checking' }
const statusListeners = new Set<() => void>()
function setStatus(next: CloudStatus) {
  status = next
  for (const l of statusListeners) l()
}
export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(
    (l) => { statusListeners.add(l); return () => { statusListeners.delete(l) } },
    () => status,
    () => status,
  )
}

// ── Rows ────────────────────────────────────────────────────────

type Row = Record<string, unknown> & { id: string }
const TABLES = ['properties', 'units', 'loans', 'vendors', 'tenants', 'issues', 'transactions', 'issue_notes', 'reminders', 'letters', 'docs', 'trips'] as const
/** Tables added after launch: until the account's database has them, their rows stay on this device. */
const OPTIONAL = new Set<string>(['docs', 'trips'])
type Table = (typeof TABLES)[number]
type Rows = Record<Table, Row[]>

const iso = (ms: number) => new Date(ms).toISOString()
const ms = (s: unknown) => (typeof s === 'string' ? Date.parse(s) : Date.now())
const n = <T,>(v: T | undefined | '') => (v === undefined || v === '' ? null : v)
const d = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10) : undefined)

export function toRows(db: DB, bookId: string): Rows {
  const issueOfTx = new Map<string, string>()
  for (const i of db.issues) for (const t of i.transactionIds) issueOfTx.set(t, i.id)
  return {
    properties: db.properties.map((p) => ({
      id: p.id, book_id: bookId, name: p.name, address: p.address, city: p.city, state: p.state, zip: p.zip, type: p.type,
      color: p.color, purchase_price: n(p.purchasePrice), purchase_date: n(p.purchaseDate),
      land_value: n(p.landValue), closing_costs: n(p.closingCosts), in_service_date: n(p.inServiceDate), archived: !!p.archived, created_at: iso(p.createdAt),
    })),
    units: db.properties.flatMap((p) => p.units.map((u, i) => ({ id: u.id, book_id: bookId, property_id: p.id, label: u.label, rent: u.rent, sort: i }))),
    loans: db.loans.map((l) => ({
      id: l.id, book_id: bookId, property_id: l.propertyId, lender: l.lender, payment: l.payment, rate: l.rate, balance: l.balance,
      balance_as_of: l.balanceAsOf, escrow_taxes: l.escrowTaxes ?? 0, escrow_insurance: l.escrowInsurance ?? 0, due_day: n(l.dueDay),
      closed: !!l.closed, created_at: iso(l.createdAt),
    })),
    vendors: db.vendors.map((v) => ({
      id: v.id, book_id: bookId, name: v.name, trade: v.trade, phone: v.phone, email: v.email, notes: v.notes,
      aka: v.aka ?? [], w9: !!v.w9, no_1099: !!v.no1099, created_at: iso(v.createdAt),
    })),
    tenants: db.tenants.map((t) => ({
      id: t.id, book_id: bookId, property_id: t.propertyId, unit_id: t.unitId, name: t.name, email: t.email, phone: t.phone,
      lease_start: n(t.leaseStart), lease_end: n(t.leaseEnd), due_day: t.dueDay, deposit: n(t.deposit), move_out: n(t.moveOut),
      notes: t.notes, deposit_settled_on: n(t.depositSettledOn), deposit_statement: t.depositStatement ?? '', fees_waived: t.feesWaived ?? [], created_at: iso(t.createdAt),
    })),
    issues: db.issues.map((i) => ({
      id: i.id, book_id: bookId, property_id: i.propertyId, unit_id: n(i.unitId), tenant_id: n(i.tenantId), kind: i.kind, title: i.title,
      details: i.details, priority: i.priority, status: i.status, reported_on: i.reportedOn, scheduled_for: n(i.scheduledFor), vendor: i.vendor,
      resolved_on: n(i.resolvedOn), opened_by: i.openedBy ?? 'landlord', files: i.files ?? [], created_at: iso(i.createdAt),
    })),
    transactions: db.transactions.map((t) => ({
      id: t.id, book_id: bookId, property_id: t.propertyId, unit_id: n(t.unitId), issue_id: issueOfTx.get(t.id) ?? null, date: t.date,
      kind: t.kind, category_id: t.categoryId, amount: t.amount, payee: t.payee, memo: t.memo, account: t.account, bank_text: t.bankText ?? '', tenant_id: n(t.tenantId), loan_id: n(t.loanId), files: t.files ?? [], created_at: iso(t.createdAt),
    })),
    issue_notes: db.issues.flatMap((i) => i.notes.map((x) => ({
      id: x.id ?? i.id + ':' + x.at, issue_id: i.id, book_id: bookId, author: x.author ?? 'landlord',
      internal: x.author === 'tenant' ? false : !x.shared, text: x.text, at: iso(x.at),
    }))),
    letters: db.letters.map((l) => ({
      id: l.id, book_id: bookId, tenant_id: l.tenantId, issue_id: n(l.issueId), kind: l.kind, subject: l.subject, body: l.body,
      sent_on: l.sentOn, via: l.via, month: n(l.month), created_at: iso(l.createdAt),
    })),
    reminders: db.reminders.map((r) => ({
      id: r.id, book_id: bookId, property_id: n(r.propertyId), unit_id: n(r.unitId), title: r.title, due: r.due, repeat: r.repeat,
      notes: r.notes, completed: r.completed, created_at: iso(r.createdAt),
    })),
    docs: db.docs.map((x) => ({
      id: x.id, book_id: bookId, file_id: x.fileId, name: x.name, kind: x.kind, property_id: n(x.propertyId), unit_id: n(x.unitId),
      added_on: x.addedOn, read: x.read ?? null, no_entry: !!x.noEntry, note: x.note ?? '', created_at: iso(x.createdAt),
    })),
    trips: db.trips.map((t) => ({
      id: t.id, book_id: bookId, property_id: t.propertyId, date: t.date, miles: t.miles, purpose: t.purpose, created_at: iso(t.createdAt),
    })),
  }
}

/** A text[] column as an optional list (empty → left out). */
const list = (v: unknown): string[] | undefined => (Array.isArray(v) && v.length ? (v as string[]) : undefined)

const BOOK_COLS = 'id, business_name, accounts, grace_days, bank_rules, late_fee_mode, late_fee_value, deposit_return_days, contact_phone, pay_instructions, forecast'

interface BookRow {
  id: string; business_name: string; accounts: string[]; grace_days: number; bank_rules?: BankRule[] | null
  late_fee_mode?: LateFee['mode'] | null; late_fee_value?: number | string | null; deposit_return_days?: number | null
  contact_phone?: string | null; pay_instructions?: string | null; forecast?: ForecastSettings | Record<string, never> | null
  /** Smaller settings kept together (added later; missing until the account's database is updated). */
  prefs?: Prefs | null
}

interface Prefs { noReceipt?: string[] }

export function fromRows(rows: Rows, book: BookRow, prev: DB): DB {
  const units = new Map<string, Row[]>()
  for (const u of rows.units) units.set(u.property_id as string, [...(units.get(u.property_id as string) ?? []), u])
  const notes = new Map<string, Row[]>()
  for (const x of rows.issue_notes) notes.set(x.issue_id as string, [...(notes.get(x.issue_id as string) ?? []), x])
  const txOfIssue = new Map<string, string[]>()
  for (const t of rows.transactions) if (t.issue_id) txOfIssue.set(t.issue_id as string, [...(txOfIssue.get(t.issue_id as string) ?? []), t.id])

  const properties: Property[] = rows.properties.map((p) => ({
    id: p.id, name: p.name as string, address: p.address as string, city: p.city as string, state: p.state as string, zip: p.zip as string,
    type: p.type as Property['type'], color: p.color as string, purchasePrice: (p.purchase_price as number | null) ?? undefined,
    purchaseDate: d(p.purchase_date),
    landValue: p.land_value == null ? undefined : Number(p.land_value), closingCosts: p.closing_costs == null ? undefined : Number(p.closing_costs),
    inServiceDate: d(p.in_service_date), archived: !!p.archived, createdAt: ms(p.created_at),
    units: (units.get(p.id) ?? []).sort((a, b) => (a.sort as number) - (b.sort as number)).map((u) => ({ id: u.id, label: u.label as string, rent: Number(u.rent) })),
  }))
  const loans: Loan[] = rows.loans.map((l) => ({
    id: l.id, propertyId: l.property_id as string, lender: l.lender as string, payment: Number(l.payment), rate: Number(l.rate),
    balance: Number(l.balance), balanceAsOf: d(l.balance_as_of) ?? '', escrowTaxes: Number(l.escrow_taxes) || undefined,
    escrowInsurance: Number(l.escrow_insurance) || undefined, dueDay: (l.due_day as number | null) ?? undefined,
    closed: l.closed ? true : undefined, createdAt: ms(l.created_at),
  }))
  const vendors: Vendor[] = rows.vendors.map((v) => ({
    id: v.id, name: v.name as string, trade: v.trade as Vendor['trade'], phone: v.phone as string, email: v.email as string, notes: v.notes as string,
    aka: list(v.aka), w9: v.w9 ? true : undefined, no1099: v.no_1099 ? true : undefined, createdAt: ms(v.created_at),
  }))
  const tenants: Tenant[] = rows.tenants.map((t) => ({
    id: t.id, propertyId: t.property_id as string, unitId: t.unit_id as string, name: t.name as string, email: t.email as string, phone: t.phone as string,
    leaseStart: d(t.lease_start), leaseEnd: d(t.lease_end), dueDay: t.due_day as number, deposit: t.deposit == null ? undefined : Number(t.deposit),
    moveOut: d(t.move_out), notes: t.notes as string, portalLinked: !!t.user_id,
    depositSettledOn: d(t.deposit_settled_on), depositStatement: (t.deposit_statement as string | null) || undefined, feesWaived: ((t.fees_waived as string[] | null) ?? []).length ? (t.fees_waived as string[]) : undefined, createdAt: ms(t.created_at),
  }))
  const issues: Issue[] = rows.issues.map((i) => ({
    id: i.id, propertyId: i.property_id as string, unitId: (i.unit_id as string | null) ?? undefined, tenantId: (i.tenant_id as string | null) ?? undefined,
    kind: i.kind as Issue['kind'], title: i.title as string, details: i.details as string, priority: i.priority as Issue['priority'], status: i.status as Issue['status'],
    reportedOn: d(i.reported_on) ?? '', scheduledFor: d(i.scheduled_for), vendor: i.vendor as string, resolvedOn: d(i.resolved_on),
    openedBy: i.opened_by as Issue['openedBy'], files: list(i.files), transactionIds: txOfIssue.get(i.id) ?? [], createdAt: ms(i.created_at), updatedAt: ms(i.updated_at),
    notes: (notes.get(i.id) ?? []).sort((a, b) => ms(a.at) - ms(b.at)).map((x): IssueNote => ({
      id: x.id, at: ms(x.at), text: x.text as string, author: x.author as IssueNote['author'], shared: !x.internal,
    })),
  }))
  const transactions: Transaction[] = rows.transactions.map((t) => ({
    id: t.id, date: d(t.date) ?? '', propertyId: t.property_id as string, unitId: (t.unit_id as string | null) ?? undefined, kind: t.kind as Transaction['kind'],
    categoryId: t.category_id as string, amount: Number(t.amount), payee: t.payee as string, memo: t.memo as string, account: t.account as string, bankText: (t.bank_text as string | null) || undefined, tenantId: (t.tenant_id as string | null) ?? undefined, loanId: (t.loan_id as string | null) ?? undefined, files: list(t.files),
    createdAt: ms(t.created_at), updatedAt: ms(t.updated_at),
  }))
  const letters: Letter[] = rows.letters.map((l) => ({
    id: l.id, tenantId: l.tenant_id as string, issueId: (l.issue_id as string | null) ?? undefined, kind: l.kind as Letter['kind'], subject: l.subject as string,
    body: l.body as string, sentOn: d(l.sent_on) ?? '', via: l.via as Letter['via'], month: (l.month as string | null) ?? undefined, createdAt: ms(l.created_at),
  }))
  const reminders: Reminder[] = rows.reminders.map((r) => ({
    id: r.id, title: r.title as string, propertyId: (r.property_id as string | null) ?? undefined, unitId: (r.unit_id as string | null) ?? undefined,
    due: d(r.due) ?? '', repeat: r.repeat as Reminder['repeat'], notes: r.notes as string, completed: ((r.completed as string[]) ?? []).map((x) => x.slice(0, 10)),
    createdAt: ms(r.created_at),
  }))
  const docs: Doc[] = missing.has('docs') ? prev.docs : rows.docs.map((x) => ({
    id: x.id, fileId: x.file_id as string, name: x.name as string, kind: x.kind as Doc['kind'], propertyId: (x.property_id as string | null) ?? undefined,
    unitId: (x.unit_id as string | null) ?? undefined, addedOn: d(x.added_on) ?? '', read: (x.read as DocRead | null) ?? undefined,
    noEntry: x.no_entry ? true : undefined, note: (x.note as string | null) || undefined, createdAt: ms(x.created_at),
  }))
  const trips: Trip[] = missing.has('trips') ? prev.trips : rows.trips.map((t) => ({
    id: t.id, date: d(t.date) ?? '', propertyId: t.property_id as string, miles: Number(t.miles), purpose: (t.purpose as string | null) ?? '', createdAt: ms(t.created_at),
  }))
  return {
    version: 2, properties, loans, vendors, tenants, transactions, issues, reminders, letters, docs, trips,
    settings: { ...prev.settings, businessName: book.business_name, accounts: book.accounts, graceDays: book.grace_days, bankRules: book.bank_rules ?? [],
      lateFee: { mode: book.late_fee_mode ?? 'none', value: Number(book.late_fee_value ?? 0) }, depositReturnDays: book.deposit_return_days ?? 30,
      contactPhone: book.contact_phone || undefined, payInstructions: book.pay_instructions || undefined,
      forecast: book.forecast && 'startDate' in book.forecast ? (book.forecast as ForecastSettings) : prev.settings.forecast,
      noReceipt: prefsMissing ? prev.settings.noReceipt : book.prefs?.noReceipt ?? [] },
  }
}

// ── Load / push ─────────────────────────────────────────────────

async function fetchRows(sb: SupabaseClient, bookId: string): Promise<Rows> {
  const out = {} as Rows
  await Promise.all(TABLES.map(async (t) => {
    const all: Row[] = []
    // Page through in 1000-row chunks (PostgREST default cap).
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(t).select('*').eq('book_id', bookId).range(from, from + 999)
      // Newer tables need a one-time database update; until then their rows stay on this device.
      if (error && OPTIONAL.has(t) && (error.message.includes(t) || /schema cache|does not exist/i.test(error.message))) { missing.add(t); break }
      if (error) throw error
      missing.delete(t)
      all.push(...(data as Row[]))
      if (!data || data.length < 1000) break
    }
    out[t] = all
  }))
  return out
}

/** The book's prefs column; null (and prefsMissing) before the account's database has it. */
async function fetchPrefs(sb: SupabaseClient, id: string): Promise<Prefs | null> {
  const { data, error } = await sb.from('books').select('prefs').eq('id', id).single()
  prefsMissing = !!error && /prefs|schema cache|does not exist/i.test(error.message)
  return error ? null : ((data as { prefs: Prefs | null }).prefs ?? {})
}

let lastRows: Rows | null = null
/** Newer tables the account's database doesn't have yet (their rows are kept on this device only). */
const missing = new Set<string>()
let prefsMissing = false
/** True while the account needs the one-time database update for Files, mileage and receipts. */
export function filesNeedUpdate() { return missing.size > 0 || prefsMissing }
let lastBook: string | null = null
let queue: Promise<void> = Promise.resolve()
let pending = 0
let bookId = ''

const strip = (r: Row) => { const { created_at: _c, ...rest } = r; void _c; return rest }

function diff(prev: Rows, next: Rows) {
  const upserts: [Table, Row[]][] = []
  const deletes: [Table, string[]][] = []
  for (const t of TABLES) {
    const before = new Map(prev[t].map((r) => [r.id, JSON.stringify(strip(r))]))
    const after = new Set(next[t].map((r) => r.id))
    const changed = next[t].filter((r) => before.get(r.id) !== JSON.stringify(strip(r)))
    if (changed.length) upserts.push([t, changed])
    const gone = prev[t].filter((r) => !after.has(r.id)).map((r) => r.id)
    if (gone.length) deletes.push([t, gone])
  }
  return { upserts, deletes }
}

function bookRow(db: DB) {
  return JSON.stringify({ business_name: db.settings.businessName, accounts: db.settings.accounts, grace_days: db.settings.graceDays ?? 5, bank_rules: db.settings.bankRules ?? [],
    late_fee_mode: db.settings.lateFee?.mode ?? 'none', late_fee_value: db.settings.lateFee?.value ?? 0, deposit_return_days: db.settings.depositReturnDays ?? 30,
    contact_phone: db.settings.contactPhone ?? '', pay_instructions: db.settings.payInstructions ?? '',
    ...(db.settings.forecast ? { forecast: db.settings.forecast } : {}),
    ...(prefsMissing ? {} : { prefs: { noReceipt: db.settings.noReceipt ?? [] } satisfies Prefs }) })
}

async function apply(sb: SupabaseClient, ops: ReturnType<typeof diff>, book: string | null) {
  if (book) {
    const { error } = await sb.from('books').update(JSON.parse(book)).eq('id', bookId)
    if (error) throw error
  }
  for (const [t, rows] of ops.upserts) {
    if (missing.has(t)) continue
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(t).upsert(rows.slice(i, i + 500), { onConflict: 'id' })
      if (error) throw error
    }
  }
  // Children first so foreign keys never block a delete.
  for (const [t, ids] of [...ops.deletes].reverse()) {
    if (missing.has(t)) continue
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sb.from(t).delete().in('id', ids.slice(i, i + 200)).eq('book_id', bookId)
      if (error) throw error
    }
  }
}

function onLocalChange(_prev: DB, next: DB) {
  const sb = getSupabase()
  if (!sb || !lastRows) return
  const nextRows = toRows(next, bookId)
  const ops = diff(lastRows, nextRows)
  const nb = bookRow(next)
  const bookChanged = nb !== lastBook ? nb : null
  lastRows = nextRows
  lastBook = nb
  if (!ops.upserts.length && !ops.deletes.length && !bookChanged) return
  pending++
  setStatus({ ...status, state: 'saving' })
  queue = queue.then(() => apply(sb, ops, bookChanged)).then(
    () => { pending--; if (!pending && status.state !== 'error') setStatus({ ...status, state: 'synced', error: undefined }) },
    (e: { message?: string }) => { pending--; setStatus({ ...status, state: 'error', error: e?.message ?? 'Could not save' }) },
  )
}

/** Make the server match the in-memory books exactly (first upload, or recovery after an error). */
export async function reconcile(): Promise<void> {
  const sb = getSupabase()
  if (!sb || !bookId) return
  setStatus({ ...status, state: 'saving' })
  try {
    const server = await fetchRows(sb, bookId)
    const local = toRows(getDB(), bookId)
    const ops = diff(server, local)
    // Upsert everything local regardless (cheap, and fixes anything half-written).
    ops.upserts = TABLES.map((t) => [t, local[t]] as [Table, Row[]]).filter(([, r]) => r.length > 0)
    await queue
    await apply(sb, ops, bookRow(getDB()))
    lastRows = local
    lastBook = bookRow(getDB())
    setStatus({ ...status, state: 'synced', error: undefined })
  } catch (e) {
    setStatus({ ...status, state: 'error', error: (e as { message?: string })?.message ?? 'Could not save' })
  }
}

/** Pull the latest from the server (e.g. a tenant just sent a request). Skipped while saving. */
export async function refresh(): Promise<void> {
  const sb = getSupabase()
  if (!sb || !bookId || pending || status.state === 'error') return
  try {
    const { data: book } = await sb.from('books').select(BOOK_COLS).eq('id', bookId).single()
    const rows = await fetchRows(sb, bookId)
    const prefs = await fetchPrefs(sb, bookId)
    if (pending || !book) return
    const next = fromRows(rows, { ...(book as BookRow), prefs }, getDB())
    lastRows = toRows(next, bookId)
    lastBook = bookRow(next)
    applyFromCloud(next)
  } catch {
    // Offline — keep what we have.
  }
}

// ── Companies ───────────────────────────────────────────────────
// One account can keep several companies (an LLC, a partnership…). Each is its own `books` row with
// its own properties, tenants and money; nothing is shared between them. Switching reloads the app
// so nothing from one company can linger in the other.

const pickKey = (userId: string) => 'njs:propman:company:' + userId
const cacheKey = (userId: string, book: string) => 'njs:propman:cloud:' + userId + ':' + book

function readPick(userId: string): string | null {
  try { return window.localStorage.getItem(pickKey(userId)) } catch { return null }
}
function writePick(userId: string, book: string) {
  try { window.localStorage.setItem(pickKey(userId), book) } catch { /* private mode */ }
}

/** Open another company. Waits for any unsaved changes first. */
export async function switchCompany(id: string): Promise<void> {
  if (!status.userId || id === bookId) return
  await queue
  writePick(status.userId, id)
  window.location.assign('/propman')
}

/** Start a new, empty company and open it. Returns an error message, or null. */
export async function addCompany(name: string): Promise<string | null> {
  const sb = getSupabase()
  if (!sb || !status.userId) return 'Sign in first.'
  const clean = name.trim()
  if (!clean) return 'Give it a name.'
  const { data, error } = await sb.from('books').insert({ owner_id: status.userId, business_name: clean }).select('id').single()
  if (error) {
    if (/duplicate key|owner_id_key/i.test(error.message)) return 'Your account needs a one-time update before it can hold a second company.'
    return error.message
  }
  await queue
  writePick(status.userId, (data as { id: string }).id)
  window.location.assign('/propman')
  return null
}

// ── Partners ────────────────────────────────────────────────────
// The owner of a company can share it with someone by email: they sign in with that email and the
// company shows up in their switcher. Editors can change anything but the partner list; viewers only look.

export interface Member { id: string; email: string; role: 'editor' | 'viewer'; joined: boolean }

export async function listMembers(): Promise<Member[]> {
  const sb = getSupabase()
  if (!sb || !bookId) return []
  const { data } = await sb.from('book_members').select('id, email, role, user_id').eq('book_id', bookId).order('created_at')
  return ((data ?? []) as { id: string; email: string; role: Member['role']; user_id: string | null }[])
    .map((m) => ({ id: m.id, email: m.email, role: m.role, joined: !!m.user_id }))
}

/** Share this company with someone and email them a sign-in link. Returns an error message, or null. */
export async function inviteMember(email: string, role: Member['role']): Promise<string | null> {
  const sb = getSupabase()
  if (!sb || !bookId) return 'Sign in first.'
  const em = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return 'That doesn’t look like an email address.'
  if (em === status.email?.toLowerCase()) return 'That’s your own email.'
  const { error } = await sb.from('book_members').insert({ book_id: bookId, email: em, role })
  if (error) {
    if (/duplicate key/i.test(error.message)) return 'They’re already on the list.'
    if (/book_members|schema cache|does not exist/i.test(error.message)) return 'Your account needs a one-time update before you can share a company.'
    return error.message
  }
  await sendMagicLink(em, '/propman')
  return null
}

/** Email the sign-in link again. */
export async function resendInvite(email: string): Promise<string | null> {
  return sendMagicLink(email, '/propman')
}

export async function setMemberRole(id: string, role: Member['role']): Promise<string | null> {
  const sb = getSupabase()
  if (!sb) return 'Sign in first.'
  const { error } = await sb.from('book_members').update({ role }).eq('id', id)
  return error ? error.message : null
}

export async function removeMember(id: string): Promise<string | null> {
  const sb = getSupabase()
  if (!sb) return 'Sign in first.'
  const { error } = await sb.from('book_members').delete().eq('id', id)
  return error ? error.message : null
}

/** A partner stops seeing a shared company. */
export async function leaveCompany(): Promise<string | null> {
  const sb = getSupabase()
  if (!sb || !bookId || !status.userId) return 'Sign in first.'
  await queue
  const { error } = await sb.from('book_members').delete().eq('book_id', bookId).eq('user_id', status.userId)
  if (error) return error.message
  try { window.localStorage.removeItem(pickKey(status.userId)) } catch { /* private mode */ }
  window.location.assign('/propman')
  return null
}

// ── Session lifecycle ───────────────────────────────────────────

let started = false

/** Called once by the landlord app shell. */
export async function startCloud(): Promise<void> {
  if (started) return
  started = true
  const sb = getSupabase()
  if (!sb) { setStatus({ state: 'off' }); return }
  const { data: { session } } = await sb.auth.getSession()
  const user = session?.user
  if (!user) { setStatus({ state: 'signed-out' }); return }
  const base = { email: user.email ?? undefined, userId: user.id }
  setStatus({ ...base, state: 'checking' })

  // Pick up any company someone shared with this email (no-op if none, or before partners are set up).
  await sb.rpc('member_claim').then(() => undefined, () => undefined)
  // Every company this account can open (its own, then shared ones), oldest first. The one last picked on this device opens.
  const { data: list, error } = await sb.from('books').select(BOOK_COLS + ', owner_id').order('created_at', { ascending: true })
  if (error) { setStatus({ ...base, state: 'error', error: error.message }); return }
  const { data: mine } = await sb.from('book_members').select('book_id, role').eq('user_id', user.id)
  const roleOf = new Map(((mine ?? []) as { book_id: string; role: CompanyRole }[]).map((m) => [m.book_id, m.role]))
  const withRole = ((list ?? []) as unknown as (BookRow & { owner_id: string })[]).map((b) => ({ ...b, role: (b.owner_id === user.id ? 'owner' : roleOf.get(b.id) ?? 'viewer') as CompanyRole }))
  const all = [...withRole.filter((b) => b.role === 'owner'), ...withRole.filter((b) => b.role !== 'owner')]
  if (!all.length) {
    // Signed in but no books: a tenant, or a landlord who hasn't set up yet.
    const { data: home } = await sb.rpc('portal_home')
    setStatus({ ...base, state: Array.isArray(home) && home.length ? 'tenant' : 'no-books' })
    return
  }
  const picked = readPick(user.id)
  const book = all.find((b) => b.id === picked) ?? all[0]
  const companies = all.map((b) => ({ id: b.id, name: b.business_name, role: b.role }))
  const role = book.role
  setReadOnly(role === 'viewer')
  bookId = book.id
  const key = cacheKey(user.id, bookId)
  // Show the cached copy right away, then replace it with the server's.
  const cached = readCloudCache(key) ?? (book === all[0] ? readCloudCache('njs:propman:cloud:' + user.id) : null)
  if (cached) enterCloud(key, cached, onLocalChange)
  try {
    const rows = await fetchRows(sb, bookId)
    const prefs = await fetchPrefs(sb, bookId)
    const next = fromRows(rows, { ...book, prefs }, cached ?? emptyDB())
    // Files and trips kept on this device before the account had a place for them: carry them up now.
    const canCarry = (t: 'docs' | 'trips') => !missing.has(t) && !rows[t].length && !!cached?.[t]?.length && role !== 'viewer'
    const carryDocs = canCarry('docs'), carryTrips = canCarry('trips')
    if (carryDocs) next.docs = cached!.docs
    if (carryTrips) next.trips = cached!.trips
    const carriedPrefs = !prefsMissing && prefs && !prefs.noReceipt && cached?.settings.noReceipt?.length && role !== 'viewer'
    if (carriedPrefs) next.settings.noReceipt = cached!.settings.noReceipt
    lastRows = toRows({ ...next, docs: carryDocs ? [] : next.docs, trips: carryTrips ? [] : next.trips }, bookId)
    lastBook = carriedPrefs ? null : bookRow(next)
    if (cached) applyFromCloud(next)
    else enterCloud(key, next, onLocalChange)
    setStatus({ ...base, bookId, role, companies, state: 'synced' })
    if (carryDocs || carryTrips || carriedPrefs) onLocalChange(next, next)
    startFileSync(sb, bookId)
  } catch (e) {
    setStatus({ ...base, bookId, role, companies, state: 'error', error: (e as { message?: string })?.message ?? 'Could not load' })
  }
  window.addEventListener('focus', () => { void refresh() })
  setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 60_000)
}

/** First sign-in as a landlord: create the books, optionally seeded from this device's local books. */
export async function createBooks(seed: DB | null): Promise<void> {
  const sb = getSupabase()
  if (!sb || !status.userId) return
  const s = seed?.settings
  const { data, error } = await sb.from('books')
    .insert({ owner_id: status.userId, business_name: s?.businessName ?? 'My Rentals', accounts: s?.accounts ?? ['Checking', 'Credit card', 'Cash'], grace_days: s?.graceDays ?? 5, bank_rules: s?.bankRules ?? [],
      late_fee_mode: s?.lateFee?.mode ?? 'none', late_fee_value: s?.lateFee?.value ?? 0, deposit_return_days: s?.depositReturnDays ?? 30 })
    .select(BOOK_COLS).single()
  if (error) { setStatus({ ...status, state: 'error', error: error.message }); return }
  bookId = (data as BookRow).id
  writePick(status.userId, bookId)
  const start = seed ?? emptyDB()
  lastRows = toRows(emptyDB(), bookId)
  lastBook = bookRow(start)
  enterCloud(cacheKey(status.userId, bookId), start, onLocalChange)
  setStatus({ ...status, bookId, role: 'owner', companies: [{ id: bookId, name: (data as BookRow).business_name, role: 'owner' }], state: 'saving' })
  await reconcile()
  startFileSync(sb, bookId)
}

export async function signOut(): Promise<void> {
  const sb = getSupabase()
  await sb?.auth.signOut()
  stopFileSync()
  lastRows = null
  bookId = ''
  leaveCloud()
  setStatus({ state: 'signed-out' })
}

/** Landlord sign-in with email and password. */
export async function signInWithPassword(email: string, password: string): Promise<string | null> {
  const sb = getSupabase()
  if (!sb) return 'Accounts aren’t set up yet.'
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
  if (!error) return null
  if (/invalid login credentials/i.test(error.message)) return 'That email and password don’t match. If you haven’t set a password yet, use “Email me a link”.'
  if (/rate limit|too many/i.test(error.message)) return 'Too many tries. Wait a few minutes and try again.'
  return error.message
}

/** Set or change the signed-in user's password. */
export async function setPassword(password: string): Promise<string | null> {
  const sb = getSupabase()
  if (!sb) return 'Accounts aren’t set up yet.'
  const { error } = await sb.auth.updateUser({ password })
  if (!error) return null
  if (/should be different/i.test(error.message)) return 'That’s already your password.'
  if (/at least|weak|short/i.test(error.message)) return 'Pick a longer password (at least 8 characters).'
  return error.message
}

/**
 * Email a sign-in link. `next` is where to land afterwards (inside /propman).
 * Sent with the implicit flow, so the link carries the session itself and works in any browser
 * (Gmail's in-app browser, another phone). The default PKCE link only works in the browser
 * that asked for it. /propman/auth/finish picks the session up from the link.
 */
export async function sendMagicLink(email: string, next: string): Promise<string | null> {
  const cfg = getPropManConfig()
  if (!cfg) return 'Accounts aren’t set up yet.'
  const sender = createClient(cfg.url, cfg.anonKey, { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const redirect = window.location.origin + '/propman/auth/callback?next=' + encodeURIComponent(next)
  const { error } = await sender.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect, shouldCreateUser: true } })
  if (!error) return null
  if (/rate limit|too many/i.test(error.message)) return 'Too many sign-in emails in the last hour. Use the newest one you already got, or try again in about an hour.'
  if (/security purposes|after \d+ seconds/i.test(error.message)) return 'Just sent one. Check your email, or wait a minute before asking again.'
  return error.message
}
