import { getSnapshot } from '@/lib/money/store'

import { NothingYet, PageHead } from '../../_ui/kit'
import { type TxnView, TxnTable } from './table'

export const metadata = { title: 'Transactions' }

export default async function ActivityPage() {
  const snap = await getSnapshot()
  const head = (
    <PageHead eyebrow="Transactions" title="Everything that moved">
      Pulled from your banks automatically. Tap a category to correct it; the correction sticks for that merchant from then on.
    </PageHead>
  )
  if (!snap.accounts.length) return <>{head}<NothingYet /></>

  const accounts = new Map(snap.accounts.map((a) => [a.id, a]))
  const txns: TxnView[] = [...snap.transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 1500)
    .map((t) => {
      const a = accounts.get(t.accountId)
      return {
        id: t.id, date: t.date, merchant: t.merchant, name: t.name, amount: t.amount, category: t.category,
        account: a ? `${a.name}${a.mask ? ` ••${a.mask}` : ''}` : '', pending: t.pending, note: t.note,
      }
    })

  return <>{head}<TxnTable txns={txns} /></>
}
