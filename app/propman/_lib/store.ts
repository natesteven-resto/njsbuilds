'use client'

import { useSyncExternalStore } from 'react'
import { addMonths, today } from './dates'
import { emptyDB, REPEATS, type BankRule, type DB, type Doc, type Loan, type Issue, type Property, type Reminder, type Settings, type Tenant, type Transaction, type Trip, type Vendor, type Letter } from './types'
import { buildSample } from './sample'

export const STORAGE_KEY = 'njs:propman:v1'
/** Key used before the Doorbooks → PropMan rename; read once and moved over. */
const LEGACY_STORAGE_KEY = 'njs:doorbooks:v1'

const EMPTY = emptyDB()
let db: DB = EMPTY
let hydrated = false
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

/** Where the in-browser copy lives: the local books, or a per-account cache when signed in. */
let storageKey = STORAGE_KEY
/** Set by the cloud module while signed in; receives every change so it can be pushed. */
let onChange: ((prev: DB, next: DB) => void) | null = null

function persist() {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(db))
  } catch {
    // Quota or private mode — keep going in memory.
  }
}

/** v1 kept the tenant as a name + lease dates on each unit. */
interface LegacyUnit { id: string; label: string; rent: number; tenant?: string; leaseStart?: string; leaseEnd?: string }

function normalize(raw: unknown): DB | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<DB> & { version?: number }
  if (!Array.isArray(r.properties) || !Array.isArray(r.transactions)) return null
  const base = emptyDB()
  const tenants: Tenant[] = Array.isArray(r.tenants) ? r.tenants : []
  const properties: Property[] = r.properties.map((p) => {
    const units = (Array.isArray(p.units) ? p.units : []) as LegacyUnit[]
    // Migrate v1 unit tenants into tenant records.
    if (r.version !== 2) {
      for (const u of units) {
        if (!u.tenant?.trim()) continue
        tenants.push({
          id: uid(), propertyId: p.id, unitId: u.id, name: u.tenant.trim(), email: '', phone: '',
          leaseStart: u.leaseStart, leaseEnd: u.leaseEnd, dueDay: 1, notes: '', createdAt: Date.now(),
        })
      }
    }
    return { ...p, units: units.map((u) => ({ id: u.id, label: u.label, rent: u.rent ?? 0 })) }
  })
  return {
    version: 2,
    properties,
    loans: Array.isArray(r.loans) ? r.loans : [],
    vendors: Array.isArray(r.vendors) ? r.vendors : [],
    tenants,
    transactions: r.transactions,
    issues: (Array.isArray(r.issues) ? r.issues : []).map((i) => ({
      ...i,
      notes: (i.notes ?? []).map((n, k) => (n.id ? n : { ...n, id: i.id + ':n' + k + ':' + n.at })),
    })),
    reminders: Array.isArray(r.reminders) ? r.reminders : [],
    letters: Array.isArray(r.letters) ? r.letters : [],
    docs: Array.isArray(r.docs) ? r.docs : [],
    trips: Array.isArray(r.trips) ? r.trips : [],
    settings: { ...base.settings, ...(r.settings ?? {}) },
  }
}

function loadOnce() {
  if (hydrated) return
  hydrated = true
  try {
    let raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY)
      if (legacy) {
        window.localStorage.setItem(STORAGE_KEY, legacy)
        window.localStorage.removeItem(LEGACY_STORAGE_KEY)
        raw = legacy
      }
    }
    if (raw) {
      const parsed = normalize(JSON.parse(raw))
      if (parsed) {
        db = parsed
        persist()
      }
    }
  } catch {
    // Corrupt JSON — start fresh rather than crash.
  }
}

function subscribe(l: () => void) {
  listeners.add(l)
  if (!hydrated && typeof window !== 'undefined') {
    loadOnce()
    // Notify on the next tick so the first client render swaps from the server snapshot.
    queueMicrotask(emit)
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== storageKey || !e.newValue) return
    try {
      const parsed = normalize(JSON.parse(e.newValue))
      if (parsed) { db = parsed; emit() }
    } catch {
      // Ignore malformed cross-tab writes.
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

const getSnapshot = () => db
const getServerSnapshot = () => EMPTY
const getHydrated = () => hydrated
const getNotHydrated = () => false

export function useDB(): DB {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, getHydrated, getNotHydrated)
}

/** View-only partners: every change is refused here (the server refuses it too). */
let readOnly = false
let onBlocked: (() => void) | null = null
export function setReadOnly(v: boolean) { readOnly = v }
export function isReadOnly() { return readOnly }
export function onBlockedWrite(fn: (() => void) | null) { onBlocked = fn }

function set(next: DB) {
  if (readOnly) { onBlocked?.(); return }
  const prev = db
  db = next
  persist()
  emit()
  onChange?.(prev, next)
}

export function getDB(): DB {
  return db
}

/** Switch the app to an account's books (loaded from the cloud). Local books stay untouched in their own key. */
export function enterCloud(cacheKey: string, cloudDB: DB, listener: (prev: DB, next: DB) => void) {
  storageKey = cacheKey
  hydrated = true
  db = cloudDB
  onChange = listener
  persist()
  emit()
}

/** Replace the books with a fresh copy from the cloud without echoing it back. */
export function applyFromCloud(cloudDB: DB) {
  db = cloudDB
  persist()
  emit()
}

/** Sign-out: back to this device's local books. */
export function leaveCloud() {
  onChange = null
  readOnly = false
  storageKey = STORAGE_KEY
  hydrated = false
  db = EMPTY
  loadOnce()
  emit()
}

/** Read the device's local books (even while signed in), e.g. to move them into an account. */
export function readLocalBooks(): DB | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? normalize(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

/** Cached copy of an account's books, so the app opens instantly before the cloud answers. */
export function readCloudCache(cacheKey: string): DB | null {
  try {
    const raw = window.localStorage.getItem(cacheKey)
    return raw ? normalize(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

// ── Actions ─────────────────────────────────────────────────────

export function addProperty(p: Omit<Property, 'id' | 'createdAt'>): Property {
  const prop: Property = { ...p, id: uid(), createdAt: Date.now() }
  set({ ...db, properties: [...db.properties, prop] })
  return prop
}

export function updateProperty(id: string, patch: Partial<Property>) {
  const before = db.properties.find((p) => p.id === id)
  const keep = new Set((patch.units ?? before?.units ?? []).map((u) => u.id))
  const removed = new Set((before?.units ?? []).map((u) => u.id).filter((u) => !keep.has(u)))
  const drop = <T extends { unitId?: string }>(x: T): T => (x.unitId && removed.has(x.unitId) ? { ...x, unitId: undefined } : x)
  set({
    ...db,
    properties: db.properties.map((p) => (p.id === id ? { ...p, ...patch, id } : p)),
    // Same as the database: removing a unit removes its tenants and unlinks everything else.
    tenants: removed.size ? db.tenants.filter((t) => !removed.has(t.unitId)) : db.tenants,
    // (Transactions of removed tenants keep their row; the tenant link is dropped below.)
    issues: removed.size ? db.issues.map(drop) : db.issues,
    transactions: removed.size ? db.transactions.map((t) => {
      const x = drop(t)
      const gone = x.tenantId && db.tenants.some((n) => n.id === x.tenantId && removed.has(n.unitId))
      return gone ? { ...x, tenantId: undefined } : x
    }) : db.transactions,
    reminders: removed.size ? db.reminders.map(drop) : db.reminders,
  })
}

export function deleteProperty(id: string) {
  set({
    ...db,
    properties: db.properties.filter((p) => p.id !== id),
    loans: db.loans.filter((l) => l.propertyId !== id),
    tenants: db.tenants.filter((t) => t.propertyId !== id),
    transactions: db.transactions.filter((t) => t.propertyId !== id),
    issues: db.issues.filter((i) => i.propertyId !== id),
    reminders: db.reminders.filter((r) => r.propertyId !== id),
    letters: db.letters.filter((l) => db.tenants.some((t) => t.id === l.tenantId && t.propertyId !== id)),
    docs: db.docs.map((d) => (d.propertyId === id ? { ...d, propertyId: undefined, unitId: undefined } : d)),
    trips: db.trips.filter((t) => t.propertyId !== id),
  })
}

// Tenants

export function addTenant(t: Omit<Tenant, 'id' | 'createdAt'>): Tenant {
  const tenant: Tenant = { ...t, id: uid(), createdAt: Date.now() }
  set({ ...db, tenants: [...db.tenants, tenant] })
  return tenant
}

export function updateTenant(id: string, patch: Partial<Tenant>) {
  set({ ...db, tenants: db.tenants.map((t) => (t.id === id ? { ...t, ...patch, id } : t)) })
}

export function deleteTenant(id: string) {
  set({
    ...db,
    tenants: db.tenants.filter((t) => t.id !== id),
    issues: db.issues.map((i) => (i.tenantId === id ? { ...i, tenantId: undefined } : i)),
    transactions: db.transactions.map((t) => (t.tenantId === id ? { ...t, tenantId: undefined } : t)),
    letters: db.letters.filter((l) => l.tenantId !== id),
  })
}

// Issues (maintenance + incidents)

export function addIssue(i: Omit<Issue, 'id' | 'createdAt' | 'updatedAt' | 'notes' | 'transactionIds'> & Partial<Pick<Issue, 'notes' | 'transactionIds'>>): Issue {
  const now = Date.now()
  const issue: Issue = { notes: [], transactionIds: [], ...i, id: uid(), createdAt: now, updatedAt: now }
  set({ ...db, issues: [...db.issues, issue] })
  return issue
}

export function updateIssue(id: string, patch: Partial<Issue>) {
  set({ ...db, issues: db.issues.map((i) => (i.id === id ? { ...i, ...patch, id, updatedAt: Date.now() } : i)) })
}

export function addIssueNote(id: string, text: string, shared = false) {
  const issue = db.issues.find((i) => i.id === id)
  if (!issue || !text.trim()) return
  updateIssue(id, { notes: [...issue.notes, { id: uid(), at: Date.now(), text: text.trim(), author: 'landlord', shared }] })
}

export function deleteIssue(id: string) {
  set({ ...db, issues: db.issues.filter((i) => i.id !== id), letters: db.letters.map((l) => (l.issueId === id ? { ...l, issueId: undefined } : l)) })
}

// Reminders (the schedule)

export function addReminder(r: Omit<Reminder, 'id' | 'createdAt' | 'completed'>): Reminder {
  const reminder: Reminder = { ...r, completed: [], id: uid(), createdAt: Date.now() }
  set({ ...db, reminders: [...db.reminders, reminder] })
  return reminder
}

export function updateReminder(id: string, patch: Partial<Reminder>) {
  set({ ...db, reminders: db.reminders.map((r) => (r.id === id ? { ...r, ...patch, id } : r)) })
}

/** Mark done. A recurring reminder rolls its due date forward; a one-off stays as done. */
export function completeReminder(id: string, on: string) {
  const r = db.reminders.find((x) => x.id === id)
  if (!r) return
  const months = REPEATS.find((x) => x.id === r.repeat)?.months ?? 0
  let due = r.due
  if (months > 0) {
    due = addMonths(r.due, months)
    while (due <= on) due = addMonths(due, months)
  }
  updateReminder(id, { completed: [...r.completed, on], due })
}

export function undoCompleteReminder(prev: Reminder) {
  updateReminder(prev.id, { completed: prev.completed, due: prev.due })
}

export function deleteReminder(id: string) {
  set({ ...db, reminders: db.reminders.filter((r) => r.id !== id) })
}

export function addTransaction(t: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Transaction {
  const now = Date.now()
  const tx: Transaction = { ...t, id: uid(), createdAt: now, updatedAt: now }
  set({
    ...db,
    transactions: [...db.transactions, tx],
    settings: { ...db.settings, lastPropertyId: t.propertyId, lastAccount: t.account || db.settings.lastAccount },
  })
  return tx
}

export function updateTransaction(id: string, patch: Partial<Transaction>) {
  set({ ...db, transactions: db.transactions.map((t) => (t.id === id ? { ...t, ...patch, id, updatedAt: Date.now() } : t)) })
}

/** Change several transactions in one save. */
/** Change some transactions and add others in one step (one undo, one save). Returns the added ones. */
export function editTransactions(patches: Map<string, Partial<Transaction>>, adds: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>[]): Transaction[] {
  const now = Date.now()
  const added = adds.map((t, i): Transaction => ({ ...t, id: uid(), createdAt: now + i, updatedAt: now + i }))
  set({ ...db, transactions: [...db.transactions.map((t) => { const p = patches.get(t.id); return p ? { ...t, ...p, id: t.id, updatedAt: now } : t }), ...added] })
  return added
}

export function patchTransactions(patches: Map<string, Partial<Transaction>>) {
  if (!patches.size) return
  const now = Date.now()
  set({ ...db, transactions: db.transactions.map((t) => { const p = patches.get(t.id); return p ? { ...t, ...p, id: t.id, updatedAt: now } : t }) })
}

export function deleteTransaction(id: string): Transaction | undefined {
  const tx = db.transactions.find((t) => t.id === id)
  set({ ...db, transactions: db.transactions.filter((t) => t.id !== id) })
  return tx
}

/** Link a transaction (e.g. the repair bill) to an issue. */
export function linkTransactionToIssue(issueId: string, txId: string) {
  const issue = db.issues.find((i) => i.id === issueId)
  if (!issue || issue.transactionIds.includes(txId)) return
  updateIssue(issueId, { transactionIds: [...issue.transactionIds, txId] })
}

/** Bank import: add many transactions at once and remember the choices for next time. */
export function importBankTransactions(rows: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>[], rules: BankRule[]): Transaction[] {
  const now = Date.now()
  const txs = rows.map((t, i): Transaction => ({ ...t, id: uid(), createdAt: now + i, updatedAt: now + i }))
  const fresh = new Set(rules.map((r) => r.key))
  const bankRules = [...rules, ...(db.settings.bankRules ?? []).filter((r) => !fresh.has(r.key))].slice(0, 600)
  set({
    ...db,
    transactions: [...db.transactions, ...txs],
    settings: { ...db.settings, bankRules, lastAccount: rows[0]?.account || db.settings.lastAccount },
  })
  return txs
}

// Loans (mortgages)

export function addLoan(l: Omit<Loan, 'id' | 'createdAt'>): Loan {
  const loan: Loan = { ...l, id: uid(), createdAt: Date.now() }
  set({ ...db, loans: [...db.loans, loan] })
  return loan
}

export function updateLoan(id: string, patch: Partial<Loan>) {
  set({ ...db, loans: db.loans.map((l) => (l.id === id ? { ...l, ...patch, id } : l)) })
}

/** Remove a loan. Its past payments stay in the books, just no longer linked. */
export function deleteLoan(id: string) {
  set({
    ...db,
    loans: db.loans.filter((l) => l.id !== id),
    transactions: db.transactions.map((t) => (t.loanId === id ? { ...t, loanId: undefined } : t)),
  })
}

/** Add several transactions at once (a split payment). */
export function addLetter(l: Omit<Letter, 'id' | 'createdAt'>): Letter {
  const letter: Letter = { ...l, id: uid(), createdAt: Date.now() }
  set({ ...db, letters: [...db.letters, letter] })
  return letter
}

export function updateLetter(id: string, patch: Partial<Letter>) {
  set({ ...db, letters: db.letters.map((l) => (l.id === id ? { ...l, ...patch, id } : l)) })
}

export function deleteLetter(id: string): Letter | undefined {
  const l = db.letters.find((x) => x.id === id)
  set({ ...db, letters: db.letters.filter((x) => x.id !== id) })
  return l
}

export function restoreLetter(l: Letter) {
  set({ ...db, letters: [...db.letters, l] })
}

export function addVendor(v: Omit<Vendor, 'id' | 'createdAt'>): Vendor {
  const vendor: Vendor = { ...v, id: uid(), createdAt: Date.now() }
  set({ ...db, vendors: [...db.vendors, vendor] })
  return vendor
}

export function updateVendor(id: string, patch: Partial<Vendor>) {
  set({ ...db, vendors: db.vendors.map((v) => (v.id === id ? { ...v, ...patch, id } : v)) })
}

/** Deleting a vendor leaves their payments and jobs alone (they're matched by name). */
export function deleteVendor(id: string): Vendor | undefined {
  const v = db.vendors.find((x) => x.id === id)
  set({ ...db, vendors: db.vendors.filter((x) => x.id !== id) })
  return v
}

export function restoreVendor(v: Vendor) {
  set({ ...db, vendors: [...db.vendors, v] })
}

export function addTransactions(rows: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>[]): Transaction[] {
  const now = Date.now()
  const txs = rows.map((t, i): Transaction => ({ ...t, id: uid(), createdAt: now + i, updatedAt: now + i }))
  set({ ...db, transactions: [...db.transactions, ...txs], settings: { ...db.settings, lastAccount: rows[0]?.account || db.settings.lastAccount } })
  return txs
}

/** Move-out: book the deposit settlement and mark the tenant's deposit as settled. */
export function settleDeposit(tenantId: string, date: string, rows: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>[], statement?: string): Transaction[] {
  const now = Date.now()
  const txs = rows.map((t, i): Transaction => ({ ...t, id: uid(), createdAt: now + i, updatedAt: now + i }))
  set({
    ...db,
    transactions: [...db.transactions, ...txs],
    tenants: db.tenants.map((t) => (t.id === tenantId ? { ...t, depositSettledOn: date, depositStatement: statement } : t)),
  })
  return txs
}

/** Undo a settlement: remove what it booked and mark the deposit open again. */
export function unsettleDeposit(tenantId: string, txIds: string[]) {
  const gone = new Set(txIds)
  set({
    ...db,
    transactions: db.transactions.filter((t) => !gone.has(t.id)),
    tenants: db.tenants.map((t) => (t.id === tenantId ? { ...t, depositSettledOn: undefined, depositStatement: undefined } : t)),
  })
}

/** Waive (or un-waive) a month's late fee for a tenant. */
export function setFeeWaived(tenantId: string, month: string, waived: boolean) {
  const t = db.tenants.find((x) => x.id === tenantId)
  if (!t) return
  const list = (t.feesWaived ?? []).filter((m) => m !== month)
  updateTenant(tenantId, { feesWaived: waived ? [...list, month].sort() : list })
}

/** Undo a bank import. */
export function removeTransactions(ids: string[]) {
  const gone = new Set(ids)
  set({
    ...db,
    transactions: db.transactions.filter((t) => !gone.has(t.id)),
    issues: db.issues.map((i) => (i.transactionIds.some((t) => gone.has(t)) ? { ...i, transactionIds: i.transactionIds.filter((t) => !gone.has(t)) } : i)),
  })
}

export function restoreTransaction(tx: Transaction) {
  set({ ...db, transactions: [...db.transactions, tx] })
}

export function updateSettings(patch: Partial<Settings>) {
  set({ ...db, settings: { ...db.settings, ...patch } })
}

export function replaceDB(next: DB) {
  set(next)
}

export function importJSON(text: string): { ok: true; properties: number; transactions: number } | { ok: false; error: string } {
  try {
    const parsed = normalize(JSON.parse(text))
    if (!parsed) return { ok: false, error: 'That file is not a PropMan export.' }
    set(parsed)
    return { ok: true, properties: parsed.properties.length, transactions: parsed.transactions.length }
  } catch {
    return { ok: false, error: 'Could not read that file as JSON.' }
  }
}

export function exportJSON(): string {
  return JSON.stringify(db, null, 2)
}

/** Every file id a record points to (receipts on transactions, photos on issues). */
export function usedFileIds(from: DB = db): Set<string> {
  const ids = new Set<string>()
  for (const t of from.transactions) for (const f of t.files ?? []) ids.add(f)
  for (const i of from.issues) for (const f of i.files ?? []) ids.add(f)
  for (const d of from.docs) ids.add(d.fileId)
  return ids
}

// Files

export function addDocs(docs: (Omit<Doc, 'id' | 'createdAt'> & { id?: string })[]): Doc[] {
  const now = Date.now()
  const have = new Set(db.docs.map((d) => d.id))
  const added = docs.filter((d) => !d.id || !have.has(d.id)).map((d, i): Doc => ({ ...d, id: d.id || uid(), createdAt: now + i }))
  if (added.length) set({ ...db, docs: [...db.docs, ...added] })
  return added
}

export function updateDoc(id: string, patch: Partial<Doc>) {
  set({ ...db, docs: db.docs.map((d) => (d.id === id ? { ...d, ...patch, id } : d)) })
}

/** Take a file out of Files. Entries keep their copy of the receipt unless `detach`. */
export function deleteDoc(id: string, detach = false): Doc | undefined {
  const doc = db.docs.find((d) => d.id === id)
  if (!doc) return undefined
  set({
    ...db,
    docs: db.docs.filter((d) => d.id !== id),
    transactions: detach ? db.transactions.map((t) => (t.files?.includes(doc.fileId) ? { ...t, files: t.files.filter((f) => f !== doc.fileId), updatedAt: Date.now() } : t)) : db.transactions,
  })
  return doc
}

export function restoreDoc(doc: Doc) {
  set({ ...db, docs: [...db.docs, doc] })
}

/** Put a file in the books: add a new entry carrying it, or attach it to an entry that's already there. */
type NewTx = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>

/** What entering a file changed, so it can be undone. */
export interface Entered { doc: Doc; added: Transaction[]; attachedBefore?: Transaction }

/**
 * Put a file in the books: add new entries carrying it (several when it's split between properties),
 * and/or attach it to an entry already there (a bank import of the same purchase), changing that entry by `patch`.
 */
export function enterDoc(docId: string, docPatch: Partial<Doc>, entry: { adds?: NewTx[]; attachTo?: string; patch?: Partial<Transaction> }): Entered | undefined {
  const doc = db.docs.find((d) => d.id === docId)
  if (!doc) return undefined
  const now = Date.now()
  const added = (entry.adds ?? []).map((t, i): Transaction => ({ ...t, files: [...(t.files ?? []).filter((f) => f !== doc.fileId), doc.fileId], id: uid(), createdAt: now + i, updatedAt: now + i }))
  const attachedBefore = entry.attachTo ? db.transactions.find((t) => t.id === entry.attachTo) : undefined
  set({
    ...db,
    docs: db.docs.map((d) => (d.id === docId ? { ...d, ...docPatch, noEntry: undefined, id: d.id } : d)),
    transactions: [
      ...db.transactions.map((t) => (t.id === entry.attachTo ? { ...t, ...entry.patch, files: [...(t.files ?? []).filter((f) => f !== doc.fileId), doc.fileId], id: t.id, updatedAt: now } : t)),
      ...added,
    ],
    settings: added.length ? { ...db.settings, lastPropertyId: added[0].propertyId, lastAccount: added[0].account || db.settings.lastAccount } : db.settings,
  })
  return { doc, added, attachedBefore }
}

export function unenterDoc(e: Entered) {
  const gone = new Set(e.added.map((t) => t.id))
  set({
    ...db,
    docs: db.docs.map((d) => (d.id === e.doc.id ? e.doc : d)),
    transactions: db.transactions.filter((t) => !gone.has(t.id)).map((t) => (t.id === e.attachedBefore?.id ? e.attachedBefore : t)),
  })
}

/** Attach a newly saved receipt to an entry that was missing one, and list it in Files. */
export function attachReceipt(txId: string, fileId: string, name: string): Doc | undefined {
  const t = db.transactions.find((x) => x.id === txId)
  if (!t) return undefined
  const now = Date.now()
  const doc: Doc = { id: uid(), fileId, name, kind: 'receipt', propertyId: t.propertyId, unitId: t.unitId, addedOn: today(), createdAt: now }
  set({
    ...db,
    docs: [...db.docs, doc],
    transactions: db.transactions.map((x) => (x.id === txId ? { ...x, files: [...(x.files ?? []), fileId], updatedAt: now } : x)),
  })
  return doc
}

/** "There's no receipt for this one": stop listing it as missing (or list it again). */
export function setNoReceipt(txId: string, none: boolean) {
  const cur = (db.settings.noReceipt ?? []).filter((id) => id !== txId && db.transactions.some((t) => t.id === id))
  set({ ...db, settings: { ...db.settings, noReceipt: none ? [...cur, txId] : cur } })
}

// Mileage

export function addTrip(t: Omit<Trip, 'id' | 'createdAt'>): Trip {
  const trip: Trip = { ...t, id: uid(), createdAt: Date.now() }
  set({ ...db, trips: [...db.trips, trip] })
  return trip
}

export function updateTrip(id: string, patch: Partial<Trip>) {
  set({ ...db, trips: db.trips.map((t) => (t.id === id ? { ...t, ...patch, id } : t)) })
}

export function deleteTrip(id: string): Trip | undefined {
  const t = db.trips.find((x) => x.id === id)
  if (t) set({ ...db, trips: db.trips.filter((x) => x.id !== id) })
  return t
}

export function restoreTrip(t: Trip) {
  if (!db.trips.some((x) => x.id === t.id)) set({ ...db, trips: [...db.trips, t] })
}

export function resetDB() {
  set(emptyDB())
}

export function loadSample() {
  set(buildSample())
}

/** `?demo=1` on any PropMan URL seeds the sample portfolio when the books are empty. */
export function loadSampleIfEmpty(): boolean {
  if (typeof window === 'undefined') return false
  loadOnce()
  if (db.properties.length > 0 || db.transactions.length > 0) return false
  set(buildSample())
  return true
}
