'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BellRing, Building2, Camera, Car, ChartColumn, DoorOpen, FolderOpen, Menu, Plus, Receipt, Settings, Sun, Upload, Users, Wallet, Wrench, type LucideIcon } from 'lucide-react'
import { buildAgenda } from '../_lib/agenda'
import { addFiles } from '../_lib/docintake'
import { needsAttention } from '../_lib/docs'
import { startCloud, useCloudStatus } from '../_lib/cloud'
import { useInboxPull } from '../_lib/inbox'
import { rentPayeeFixes } from '../_lib/pmreport'
import { loadSampleIfEmpty, onBlockedWrite, patchTransactions, useDB } from '../_lib/store'
import type { Issue, LetterKind, Reminder, Tenant, Transaction } from '../_lib/types'
import { CompanyButton } from './CompanySwitcher'
import { IssueForm } from './IssueForm'
import { LetterSheet } from './LetterSheet'
import { Modal } from './Modal'
import { ReminderForm } from './ReminderForm'
import { TenantForm } from './TenantForm'
import { TransactionForm } from './TransactionForm'
import { TripForm } from './TripForm'
import { UIContext, type IssuePrefill, type ReminderPrefill, type TenantPrefill, type TxPrefill, type UIApi } from './ui'

interface NavItem { href: string; label: string; icon: LucideIcon; exact?: boolean; also?: string[] }

const NAV_MAIN: NavItem[] = [
  { href: '/propman', label: 'Today', icon: Sun, exact: true },
  { href: '/propman/properties', label: 'Properties', icon: Building2 },
  { href: '/propman/tenants', label: 'Tenants', icon: Users },
  { href: '/propman/maintenance', label: 'Maintenance', icon: Wrench, also: ['/propman/vendors', '/propman/schedule'] },
]
const NAV_BOOKS: NavItem[] = [
  { href: '/propman/books', label: 'Money', icon: Wallet, also: ['/propman/transactions', '/propman/cashflow'] },
  { href: '/propman/files', label: 'Files', icon: FolderOpen },
  { href: '/propman/mileage', label: 'Mileage', icon: Car },
  { href: '/propman/import', label: 'Import', icon: Upload },
  { href: '/propman/reports', label: 'Reports', icon: ChartColumn },
]
const NAV_SETTINGS: NavItem = { href: '/propman/settings', label: 'Settings', icon: Settings }

const QUICK_ADD: { id: 'rent' | 'expense' | 'issue' | 'reminder' | 'tenant'; label: string; hint: string; icon: LucideIcon }[] = [
  { id: 'rent', label: 'Rent payment', hint: 'Money in from a tenant', icon: Wallet },
  { id: 'expense', label: 'Expense / receipt', hint: 'A bill, a Home Depot run', icon: Receipt },
  { id: 'issue', label: 'Maintenance or incident', hint: 'Something broke or happened', icon: Wrench },
  { id: 'reminder', label: 'Reminder', hint: 'Filters, renewals, inspections', icon: BellRing },
  { id: 'tenant', label: 'Tenant', hint: 'New lease or move-in', icon: Users },
]

type Sheet =
  | { type: 'tx'; edit?: Transaction; prefill?: TxPrefill }
  | { type: 'tenant'; edit?: Tenant; prefill?: TenantPrefill }
  | { type: 'issue'; edit?: Issue; prefill?: IssuePrefill }
  | { type: 'reminder'; edit?: Reminder; prefill?: ReminderPrefill }
  | { type: 'letter'; tenantId: string; kind?: LetterKind; issueId?: string }
  | { type: 'trip' }
  | { type: 'add' }
  | { type: 'menu' }
  | null

interface ToastState { id: number; message: string; action?: { label: string; onClick: () => void } }

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const db = useDB()
  const [sheet, setSheet] = useState<Sheet>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const close = useCallback(() => setSheet(null), [])
  const showToast = useCallback<UIApi['toast']>((message, action) => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    const id = Date.now()
    setToast({ id, message, action })
    toastTimer.current = setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), action ? 6000 : 3200)
  }, [])

  // A view-only partner's change is refused; the page's own "Saved" message right after must not show.
  const blockedAt = useRef(0)
  const api = useMemo<UIApi>(() => ({
    openTx: (o) => setSheet({ type: 'tx', ...o }),
    openTenant: (o) => setSheet({ type: 'tenant', ...o }),
    openIssue: (o) => setSheet({ type: 'issue', ...o }),
    openReminder: (o) => setSheet({ type: 'reminder', ...o }),
    openLetter: (o) => setSheet({ type: 'letter', ...o }),
    toast: (message, action) => { if (Date.now() - blockedAt.current > 1500) showToast(message, action) },
  }), [showToast])

  // Receipts emailed in: move them into Files while the app is open.
  const onMailed = useCallback((n: number) => {
    showToast(n === 1 ? 'An emailed receipt arrived in Files' : n + ' emailed files arrived in Files', { label: 'Open', onClick: () => router.push('/propman/files') })
  }, [showToast, router])
  useInboxPull(onMailed)

  // Accounts: load the signed-in landlord's books from the cloud (no-op when accounts aren't set up).
  useEffect(() => { void startCloud() }, [])
  // Older manager imports said "Rent" as the payee; name the tenant instead. Only touches those rows.
  useEffect(() => { const fixes = rentPayeeFixes(db); if (fixes.size) patchTransactions(fixes) }, [db])
  const cloud = useCloudStatus()
  const viewOnly = cloud.role === 'viewer'
  useEffect(() => {
    onBlockedWrite(() => { blockedAt.current = Date.now(); showToast('View only. Ask the owner if something needs changing.') })
    return () => onBlockedWrite(null)
  }, [showToast])

  // Once accounts are on, the landlord app is for signed-in landlords only. Signed-out visitors go to
  // sign-in; a new account goes to Settings to set up its books; a tenant goes to their portal.
  // (Accounts off, as in local dev without keys: works on this device as before.)
  const away = cloud.state === 'signed-out' ? '/propman/login'
    : cloud.state === 'tenant' ? '/propman/portal'
    : cloud.state === 'no-books' && pathname !== '/propman/settings' ? '/propman/settings?welcome=1'
    : null
  const gated = away !== null || (cloud.state === 'checking' && !cloud.email)
  useEffect(() => { if (away) router.replace(away) }, [away, router])

  // Deep links: ?demo=1 seeds the sample portfolio into empty books; ?new=1 opens the transaction sheet
  // (handy for a home-screen shortcut or the iPhone app's quick action).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    if (sp.has('demo')) loadSampleIfEmpty()
    if (!sp.has('new')) return
    const prefill: TxPrefill | undefined = sp.get('new') === 'rent' ? { kind: 'income', categoryId: 'rent' } : undefined
    const t = setTimeout(() => api.openTx({ prefill }), 0)
    return () => clearTimeout(t)
  }, [api])

  // Keyboard: "n" opens the quick-add menu anywhere (outside inputs).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (sheet) return
      if (e.key === 'n') { e.preventDefault(); setSheet({ type: 'add' }) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [sheet])


  const under = (href: string) => pathname === href || pathname.startsWith(href + '/')
  const isActive = (href: string, exact?: boolean, also?: string[]) => (exact ? pathname === href : under(href) || !!also?.some(under))
  const canAdd = db.properties.length > 0 && !viewOnly
  const urgent = useMemo(() => (canAdd ? buildAgenda(db).filter((i) => i.tone === 'urgent').length : 0), [db, canAdd])
  const fileCount = useMemo(() => needsAttention(db), [db])
  const receiptInput = useRef<HTMLInputElement>(null)
  const addReceipt = async (list: FileList | null) => {
    if (!list?.length) return
    close()
    const { docs, errors } = await addFiles(list, { read: !!cloud.bookId && !viewOnly })
    if (receiptInput.current) receiptInput.current.value = ''
    if (errors.length) api.toast(errors.join(' '))
    if (docs.length) router.push('/propman/files')
  }

  const link = (n: NavItem) => (
    <Link key={n.href} href={n.href} className="db-navlink" aria-current={isActive(n.href, n.exact, n.also) ? 'page' : undefined} onClick={() => setSheet((s) => (s?.type === 'menu' ? null : s))}>
      <n.icon /> <span style={{ flex: 1 }}>{n.label}</span>
      {n.href === '/propman' && urgent > 0 && <span className="db-count">{urgent}</span>}
      {n.href === '/propman/files' && fileCount > 0 && <span className="db-count">{fileCount}</span>}
    </Link>
  )

  type QuickId = 'rent' | 'expense' | 'issue' | 'reminder' | 'tenant'
  const runQuick = (id: QuickId) => {
    if (id === 'rent') setSheet({ type: 'tx', prefill: { kind: 'income', categoryId: 'rent' } })
    else if (id === 'expense') setSheet({ type: 'tx', prefill: { kind: 'expense' } })
    else setSheet({ type: id })
  }

  if (gated) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}>
        <span className="db-brand-mark" aria-label="Loading PropMan"><DoorOpen size={20} /></span>
      </div>
    )
  }

  return (
    <UIContext.Provider value={api}>
      <div className="db-shell">
        <nav className="db-nav" aria-label="Main">
          <Link href="/propman" className="db-brand">
            <span className="db-brand-mark"><DoorOpen size={20} /></span>
            <span>
              <span className="db-brand-name db-display">PropMan</span>
              <span className="db-brand-sub" style={{ display: 'block' }}>Your rentals, handled</span>
            </span>
          </Link>
          <CompanyButton />
          {NAV_MAIN.map(link)}
          <div className="db-navsec">Books</div>
          {NAV_BOOKS.map(link)}
          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {link(NAV_SETTINGS)}
            <button type="button" className="db-btn db-btn-primary" onClick={() => setSheet({ type: 'add' })} disabled={!canAdd} style={{ height: 44 }}>
              <Plus /> Add <span className="db-kbd" style={{ marginLeft: 4, color: 'inherit', borderColor: 'rgba(0,0,0,.25)', background: 'rgba(0,0,0,.1)' }}>N</span>
            </button>
            <div className="db-faint" style={{ fontSize: 11.5, padding: '0 6px', lineHeight: 1.4 }}>
              {!cloud.bookId && <>{db.settings.businessName}<br /></>}
              {cloud.state === 'synced' || cloud.state === 'saving'
                ? <Link href="/propman/settings" style={{ color: 'inherit' }}>{cloud.state === 'saving' ? 'Saving…' : 'Synced'} &middot; {cloud.email}</Link>
                : cloud.state === 'error'
                  ? <Link href="/propman/settings" style={{ color: 'var(--db-expense)' }}>Not saved, tap to fix</Link>
                  : cloud.state === 'signed-out' || cloud.state === 'no-books'
                    ? <Link href={cloud.state === 'signed-out' ? '/propman/login' : '/propman/settings'} style={{ color: 'inherit' }}>Data stays on this device. Sign in to sync</Link>
                    : 'Data stays on this device.'}
            </div>
          </div>
        </nav>

        <main className="db-main">
          <div className="db-topbar">
            <Link href="/propman" className="db-brand" style={{ padding: 0 }}>
              <span className="db-brand-mark" style={{ width: 30, height: 30 }}><DoorOpen size={18} /></span>
              <span className="db-brand-name db-display" style={{ fontSize: 17 }}>PropMan</span>
            </Link>
            <CompanyButton compact />
          </div>
          {viewOnly && (
            <div className="db-card db-card-pad" style={{ maxWidth: 1180, margin: '0 auto 16px', padding: '10px 14px', fontSize: 14 }}>
              <b>View only.</b> <span className="db-sub">{db.settings.businessName} is shared with you. You can look at everything but can&rsquo;t change anything.</span>
            </div>
          )}
          {cloud.state === 'tenant' && (
            <div className="db-card db-card-pad" style={{ maxWidth: 1180, margin: '0 auto 16px', display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <span>You&rsquo;re signed in as a tenant ({cloud.email}).</span>
              <Link href="/propman/portal" className="db-btn db-btn-primary db-btn-sm">Go to your tenant portal</Link>
            </div>
          )}
          <div className="db-wrap">{children}</div>
        </main>

        <nav className="db-tabbar" aria-label="Main">
          {[NAV_MAIN[0], NAV_MAIN[2]].map((n) => (
            <Link key={n.href} href={n.href} className="db-tab" aria-current={isActive(n.href, n.exact) ? 'page' : undefined}>
              <n.icon />{n.label}{n.href === '/propman' && urgent > 0 && <span className="db-count db-count-tab">{urgent}</span>}
            </Link>
          ))}
          <div className="db-tab-add">
            <button type="button" onClick={() => setSheet({ type: 'add' })} aria-label="Add" disabled={!canAdd} style={canAdd ? undefined : { opacity: .45 }}><Plus /></button>
          </div>
          <Link href={NAV_MAIN[3].href} className="db-tab" aria-current={isActive(NAV_MAIN[3].href, false, NAV_MAIN[3].also) ? 'page' : undefined}><Wrench />Fixes</Link>
          <button type="button" className="db-tab" onClick={() => setSheet({ type: 'menu' })} style={{ background: 'none', border: 0, cursor: 'pointer', font: 'inherit' }}><Menu />More</button>
        </nav>

        {sheet?.type === 'tx' && <TransactionForm edit={sheet.edit} prefill={sheet.prefill} onClose={close} />}
        {sheet?.type === 'tenant' && <TenantForm edit={sheet.edit} prefill={sheet.prefill} onClose={close} />}
        {sheet?.type === 'issue' && <IssueForm edit={sheet.edit} prefill={sheet.prefill} onClose={close} />}
        {sheet?.type === 'trip' && <TripForm onClose={close} />}
        {sheet?.type === 'reminder' && <ReminderForm edit={sheet.edit} prefill={sheet.prefill} onClose={close} />}
        {sheet?.type === 'letter' && <LetterSheet tenantId={sheet.tenantId} kind={sheet.kind} issueId={sheet.issueId} onClose={close} />}
        {sheet?.type === 'add' && (
          <Modal title="Add" onClose={close}>
            <div className="db-quick">
              <button type="button" className="db-quick-item" onClick={() => receiptInput.current?.click()}>
                <span className="db-quick-icon"><Camera /></span>
                <span><b>Snap a receipt</b><span>Photo or PDF. Sort it out later in Files</span></span>
              </button>
              <button type="button" className="db-quick-item" onClick={() => setSheet({ type: 'trip' })}>
                <span className="db-quick-icon"><Car /></span>
                <span><b>Log a drive</b><span>Miles to a property, deducted at the IRS rate</span></span>
              </button>
              {QUICK_ADD.map((q) => (
                <button key={q.id} type="button" className="db-quick-item" onClick={() => runQuick(q.id)}>
                  <span className="db-quick-icon"><q.icon /></span>
                  <span><b>{q.label}</b><span>{q.hint}</span></span>
                </button>
              ))}
            </div>
          </Modal>
        )}
        {sheet?.type === 'menu' && (
          <Modal title="Menu" onClose={close}>
            <div style={{ display: 'grid', gap: 2 }}>
              {NAV_MAIN.map(link)}
              <div className="db-navsec">Books</div>
              {NAV_BOOKS.map(link)}
              <div className="db-navsec" />
              {link(NAV_SETTINGS)}
            </div>
          </Modal>
        )}

        <input ref={receiptInput} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void addReceipt(e.target.files)} />
        {toast && (
          <div className="db-toast" role="status">
            {toast.message}
            {toast.action && <button type="button" onClick={() => { toast.action?.onClick(); setToast(null) }}>{toast.action.label}</button>}
          </div>
        )}
      </div>
    </UIContext.Provider>
  )
}
