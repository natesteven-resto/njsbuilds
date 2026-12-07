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
import { BOOK_COLS, TABLES, bookRow as bookRowOf, diffRows, fromRows as rowsToDB, prefsColumnMissing, tableMissing, toRows, type BookRow, type Prefs, type Row, type Rows, type Table } from './rows'
import { emptyDB, type DB } from './types'

export { toRows }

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

// ── Load / push ─────────────────────────────────────────────────

async function fetchRows(sb: SupabaseClient, bookId: string): Promise<Rows> {
  const out = {} as Rows
  await Promise.all(TABLES.map(async (t) => {
    const all: Row[] = []
    // Page through in 1000-row chunks (PostgREST default cap).
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(t).select('*').eq('book_id', bookId).range(from, from + 999)
      // Newer tables need a one-time database update; until then their rows stay on this device.
      if (error && tableMissing(t, error.message)) { missing.add(t); break }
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
  prefsMissing = !!error && prefsColumnMissing(error.message)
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

const diff = diffRows
const bookRow = (db: DB) => bookRowOf(db, prefsMissing)
/** Rows → books, leaving alone whatever this account's database can't hold yet. */
export const fromRows = (rows: Rows, book: BookRow, prev: DB): DB => rowsToDB(rows, book, prev, { missing, prefsMissing })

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
