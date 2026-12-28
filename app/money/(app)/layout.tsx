import { getSnapshot } from '@/lib/money/store'

import { Shell } from '../_ui/shell'

export const dynamic = 'force-dynamic'

export default async function MoneyAppLayout({ children }: { children: React.ReactNode }) {
  // getSnapshot() checks access before it returns anything.
  const snap = await getSnapshot()
  return (
    <Shell
      mode={snap.mode}
      inbox={snap.reviews.filter((r) => r.status === 'open').length}
      attention={snap.items.filter((i) => i.status !== 'ok').length}
    >
      {children}
    </Shell>
  )
}
