// The books as database rows, and back. Pure (no React, no browser, no Supabase client) so the
// website and the iPhone app map the same way. cloud.ts does the loading and saving.

import type { BankRule, DB, Doc, DocRead, ForecastSettings, LateFee, Issue, IssueNote, Loan, Property, Reminder, Tenant, Transaction, Trip, Vendor, Letter } from './types'

// ── Rows ────────────────────────────────────────────────────────

export type Row = Record<string, unknown> & { id: string }
export const TABLES = ['properties', 'units', 'loans', 'vendors', 'tenants', 'issues', 'transactions', 'issue_notes', 'reminders', 'letters', 'docs', 'trips'] as const
/** Tables added after launch: until the account's database has them, their rows stay on this device. */
export const OPTIONAL = new Set<string>(['docs', 'trips'])
export type Table = (typeof TABLES)[number]
export type Rows = Record<Table, Row[]>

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
      land_value: n(p.landValue), closing_costs: n(p.closingCosts), in_service_date: n(p.inServiceDate), managed_by: p.managedBy?.trim() ?? '', archived: !!p.archived, created_at: iso(p.createdAt),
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

export const BOOK_COLS = 'id, business_name, accounts, grace_days, bank_rules, late_fee_mode, late_fee_value, deposit_return_days, contact_phone, pay_instructions, forecast'

export interface BookRow {
  id: string; business_name: string; accounts: string[]; grace_days: number; bank_rules?: BankRule[] | null
  late_fee_mode?: LateFee['mode'] | null; late_fee_value?: number | string | null; deposit_return_days?: number | null
  contact_phone?: string | null; pay_instructions?: string | null; forecast?: ForecastSettings | Record<string, never> | null
  /** Smaller settings kept together (added later; missing until the account's database is updated). */
  prefs?: Prefs | null
}

export interface Prefs { noReceipt?: string[] }

/** What the account's database doesn't have yet: those parts stay as they are on this device. */
export interface RowsState { missing: ReadonlySet<string>; prefsMissing: boolean }
const ALL_THERE: RowsState = { missing: new Set(), prefsMissing: false }

export function fromRows(rows: Rows, book: BookRow, prev: DB, state: RowsState = ALL_THERE): DB {
  const { missing, prefsMissing } = state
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
    inServiceDate: d(p.in_service_date), managedBy: (p.managed_by as string | null | undefined)?.trim() || undefined, archived: !!p.archived, createdAt: ms(p.created_at),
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

const strip = (r: Row) => { const { created_at: _c, ...rest } = r; void _c; return rest }

/** The row upserts and deletes that turn `prev` into `next`. */
export function diffRows(prev: Rows, next: Rows) {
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

/** The company's settings as its `books` row (JSON, so two can be compared). */
export function bookRow(db: DB, prefsMissing = false) {
  return JSON.stringify({ business_name: db.settings.businessName, accounts: db.settings.accounts, grace_days: db.settings.graceDays ?? 5, bank_rules: db.settings.bankRules ?? [],
    late_fee_mode: db.settings.lateFee?.mode ?? 'none', late_fee_value: db.settings.lateFee?.value ?? 0, deposit_return_days: db.settings.depositReturnDays ?? 30,
    contact_phone: db.settings.contactPhone ?? '', pay_instructions: db.settings.payInstructions ?? '',
    ...(db.settings.forecast ? { forecast: db.settings.forecast } : {}),
    ...(prefsMissing ? {} : { prefs: { noReceipt: db.settings.noReceipt ?? [] } satisfies Prefs }) })
}

/** True when an error says a newer table isn't in the account's database yet. */
export function tableMissing(table: string, message: string): boolean {
  return OPTIONAL.has(table) && (message.includes(table) || /schema cache|does not exist/i.test(message))
}

/** True when an error says the books.prefs column isn't there yet. */
export const prefsColumnMissing = (message: string) => /prefs|schema cache|does not exist/i.test(message)
