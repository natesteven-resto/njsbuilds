import type { Metadata, Viewport } from 'next'
import { Inter, Space_Grotesk } from 'next/font/google'
import { AppShell } from './_components/AppShell'
import './propman.css'

export const metadata: Metadata = {
  title: 'PropMan \u2014 Your rentals, handled',
  description: 'Property management for individual landlords: bookkeeping by property, tenants and leases, maintenance, reminders, and a Today list of what needs you.',
}

export const viewport: Viewport = {
  themeColor: '#0b0e13',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
const display = Space_Grotesk({ subsets: ['latin'], weight: ['500', '700'], variable: '--font-display', display: 'swap' })

export default function PropManLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={'db ' + inter.variable + ' ' + display.variable}>
      <AppShell>{children}</AppShell>
    </div>
  )
}
