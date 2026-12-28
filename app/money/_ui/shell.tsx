'use client'

import {
  Activity, CircleHelp, Droplets, FileText, Flame, Landmark, LayoutDashboard, LogOut, Menu, Route, Settings, Wallet, X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useState, useTransition } from 'react'

import { signOut } from '../actions'

const NAV = [
  { href: '/money', label: 'Overview', icon: LayoutDashboard },
  { href: '/money/debt', label: 'Debt destroyer', short: 'Debt', icon: Flame },
  { href: '/money/leaks', label: 'Money leaks', short: 'Leaks', icon: Droplets },
  { href: '/money/plan', label: 'Monthly plan', short: 'Plan', icon: Wallet },
  { href: '/money/roadmap', label: 'Wealth roadmap', short: 'Roadmap', icon: Route },
  { href: '/money/inbox', label: "What's this?", short: 'Inbox', icon: CircleHelp },
  { href: '/money/audits', label: 'Weekly report', short: 'Report', icon: FileText },
  { href: '/money/activity', label: 'Transactions', icon: Activity },
  { href: '/money/accounts', label: 'Accounts', icon: Landmark },
  { href: '/money/settings', label: 'Settings', icon: Settings },
] as const

const TABS = ['/money', '/money/debt', '/money/inbox', '/money/audits']

// ─── Toast ────────────────────────────────────────────────────────────────

const ToastCtx = createContext<(msg: string) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function Shell({ children, mode, inbox, attention }: {
  children: React.ReactNode
  mode: 'demo' | 'live'
  /** Open "What's this?" questions. */
  inbox: number
  /** Bank connections that need the owner to sign in again. */
  attention: number
}) {
  const path = usePathname()
  const router = useRouter()
  const [more, setMore] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [leaving, startLeaving] = useTransition()
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 5200)
    return () => clearTimeout(t)
  }, [toast])
  const show = useCallback((m: string) => setToast(m), [])

  const active = (href: string) => (href === '/money' ? path === '/money' : path.startsWith(href))
  const badge = (href: string) => (href === '/money/inbox' ? inbox : href === '/money/accounts' ? attention : 0)

  const link = (n: (typeof NAV)[number]) => {
    const on = active(n.href)
    const b = badge(n.href)
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={on ? 'page' : undefined}
        style={{
          display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 10, fontWeight: on ? 650 : 500,
          color: on ? 'var(--m-ink)' : 'var(--m-ink2)', background: on ? 'var(--m-raise)' : 'transparent',
        }}
      >
        <n.icon size={18} strokeWidth={on ? 2.3 : 1.9} color={on ? 'var(--m-accent)' : 'currentColor'} aria-hidden />
        <span style={{ flex: 1 }}>{n.label}</span>
        {b > 0 && <span className="pill accent" aria-label={`${b} waiting`}>{b}</span>}
      </Link>
    )
  }

  const leave = () => startLeaving(async () => {
    await signOut()
    router.replace('/money/login')
    router.refresh()
  })

  return (
    <ToastCtx.Provider value={show}>
      <div className="lg:pl-[248px]">
        {/* Desktop sidebar */}
        <aside className="hidden lg:flex" style={{ position: 'fixed', inset: '0 auto 0 0', width: 248, flexDirection: 'column', padding: 18, borderRight: '1px solid var(--m-line)', background: '#090c11' }}>
          <Link href="/money" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px 20px', fontWeight: 750, fontSize: 18, letterSpacing: '-0.02em' }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--m-accent)', color: 'var(--m-accent-ink)', display: 'grid', placeItems: 'center', fontSize: 16 }}>$</span>
            Money
          </Link>
          <nav aria-label="Money" style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>{NAV.map(link)}</nav>
          {mode === 'live' && (
            <button className="btn ghost" onClick={leave} disabled={leaving} style={{ justifyContent: 'flex-start' }}>
              <LogOut size={16} aria-hidden /> Sign out
            </button>
          )}
        </aside>

        {mode === 'demo' && (
          <div role="note" style={{ background: 'rgba(255,95,4,0.1)', borderBottom: '1px solid rgba(255,95,4,0.3)', padding: '9px 20px', fontSize: 13.5, color: '#ffc7a6', textAlign: 'center' }}>
            Sample data for an invented household. <Link href="/money/settings" style={{ textDecoration: 'underline', color: '#fff' }}>Finish setup</Link> to see your own numbers.
          </div>
        )}

        <main style={{ maxWidth: 1120, margin: '0 auto', padding: '22px 16px calc(96px + env(safe-area-inset-bottom))' }} className="lg:!px-8 lg:!pb-12 lg:!pt-8">
          {children}
        </main>

        {/* Phone tab bar */}
        <nav aria-label="Money" className="grid lg:hidden" style={{ position: 'fixed', inset: 'auto 0 0 0', zIndex: 40, gridTemplateColumns: 'repeat(5, 1fr)', background: 'rgba(9,12,17,0.94)', backdropFilter: 'blur(14px)', borderTop: '1px solid var(--m-line)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
          {NAV.filter((n) => TABS.includes(n.href)).map((n) => {
            const on = active(n.href)
            const b = badge(n.href)
            return (
              <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, padding: '9px 0 8px', fontSize: 11, fontWeight: 600, color: on ? 'var(--m-ink)' : 'var(--m-ink3)', position: 'relative' }}>
                <n.icon size={21} color={on ? 'var(--m-accent)' : 'currentColor'} aria-hidden />
                {'short' in n ? n.short : n.label}
                {b > 0 && <span aria-label={`${b} waiting`} style={{ position: 'absolute', top: 5, left: 'calc(50% + 6px)', minWidth: 17, height: 17, padding: '0 4px', borderRadius: 9, background: 'var(--m-accent)', color: 'var(--m-accent-ink)', fontSize: 11, fontWeight: 700, display: 'grid', placeItems: 'center' }}>{b}</span>}
              </Link>
            )
          })}
          <button onClick={() => setMore(true)} aria-haspopup="dialog" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, padding: '9px 0 8px', fontSize: 11, fontWeight: 600, color: 'var(--m-ink3)', background: 'none', border: 0, font: 'inherit', cursor: 'pointer' }}>
            <Menu size={21} aria-hidden />
            <span style={{ fontSize: 11, fontWeight: 600 }}>More</span>
          </button>
        </nav>

        {more && (
          <div role="dialog" aria-modal="true" aria-label="All sections" className="lg:hidden" style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.6)' }} onClick={() => setMore(false)}>
            <div onClick={(e) => { e.stopPropagation(); if ((e.target as HTMLElement).closest('a')) setMore(false) }} style={{ position: 'absolute', inset: 'auto 0 0 0', background: '#0c1016', borderTop: '1px solid var(--m-line2)', borderRadius: '18px 18px 0 0', padding: '14px 14px calc(18px + env(safe-area-inset-bottom))' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2px 8px 10px' }}>
                <span className="h2">Money</span>
                <button className="btn ghost sm" onClick={() => setMore(false)} aria-label="Close"><X size={18} /></button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{NAV.map(link)}</div>
              {mode === 'live' && (
                <button className="btn ghost" onClick={leave} disabled={leaving} style={{ justifyContent: 'flex-start', marginTop: 6, width: '100%' }}>
                  <LogOut size={16} aria-hidden /> Sign out
                </button>
              )}
            </div>
          </div>
        )}

        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    </ToastCtx.Provider>
  )
}

/** A button that runs a server action, shows it working, and reports the result. */
export function ActionButton({ run, children, working, className = 'btn', confirm, onDone, disabled, title }: {
  run: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>
  children: React.ReactNode
  working?: string
  className?: string
  /** Ask before doing something that cannot be undone. */
  confirm?: string
  onDone?: () => void
  disabled?: boolean
  title?: string
}) {
  const toast = useToast()
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      className={className}
      title={title}
      disabled={pending || disabled}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return
        start(async () => {
          const r = await run()
          if (r.ok) {
            if (r.message) toast(r.message)
            onDone?.()
            router.refresh()
          } else toast(r.error)
        })
      }}
    >
      {pending && working ? working : children}
    </button>
  )
}
