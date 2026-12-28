import type { Metadata, Viewport } from 'next'

import './money.css'

export const metadata: Metadata = {
  title: { default: 'Money', template: '%s · Money' },
  description: 'Private.',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { themeColor: '#07090d', width: 'device-width', initialScale: 1, viewportFit: 'cover' }

// Audits and bank syncs run as server actions from these pages and can take a few minutes.
export const maxDuration = 300

export default function MoneyRoot({ children }: { children: React.ReactNode }) {
  return <div className="mny">{children}</div>
}
