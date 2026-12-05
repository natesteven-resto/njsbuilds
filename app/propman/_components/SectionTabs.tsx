'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

// The small tab bar that joins pages living under one sidebar item.
const GROUPS = {
  maintenance: [
    { href: '/propman/maintenance', label: 'Repairs' },
    { href: '/propman/vendors', label: 'Vendors' },
    { href: '/propman/schedule', label: 'Reminders' },
  ],
  money: [
    { href: '/propman/books', label: 'Overview' },
    { href: '/propman/cashflow', label: 'Cash flow' },
    { href: '/propman/transactions', label: 'Transactions' },
  ],
} as const

export function SectionTabs({ group }: { group: keyof typeof GROUPS }) {
  const pathname = usePathname()
  return (
    <div className="db-seg db-seg-scroll db-noprint" role="navigation" aria-label="Section" style={{ justifySelf: 'start' }}>
      {GROUPS[group].map((t) => {
        const on = pathname === t.href || pathname.startsWith(t.href + '/')
        return <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}>{t.label}</Link>
      })}
    </div>
  )
}
