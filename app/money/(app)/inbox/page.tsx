import { catLabel } from '@/lib/money/categories'
import { getSnapshot } from '@/lib/money/store'
import { fmtDay, usd } from '@/lib/money/util'

import { Empty, Footnote, PageHead } from '../../_ui/kit'
import { type ReviewView, ReviewCard } from './card'

export const metadata = { title: "What's this?" }

export default async function InboxPage() {
  const snap = await getSnapshot()
  const txns = new Map(snap.transactions.map((t) => [t.id, t]))
  const accounts = new Map(snap.accounts.map((a) => [a.id, a]))

  const open: ReviewView[] = []
  for (const r of snap.reviews) {
    const t = txns.get(r.txnId)
    if (r.status !== 'open' || !t) continue
    const acct = accounts.get(t.accountId)
    open.push({
      id: r.id, reason: r.reason, question: r.question, detail: r.detail,
      merchant: t.merchant, amount: usd(t.amount, { cents: true }), when: fmtDay(t.date),
      account: acct ? `${acct.name}${acct.mask ? ` ••${acct.mask}` : ''}` : 'Account',
      category: t.category, categoryLabel: catLabel(t.category),
    })
  }
  const answered = snap.reviews.filter((r) => r.status === 'answered').slice(0, 12)

  return (
    <>
      <PageHead eyebrow="What's this?" title={open.length ? `${open.length} thing${open.length === 1 ? '' : 's'} to look at` : 'All caught up'}>
        When a charge is new, doubled, larger than usual, a fee, or a price increase, I ask instead of guessing. Each answer is remembered, so the same question does not come back.
      </PageHead>

      {open.length ? (
        <div style={{ display: 'grid', gap: 14, maxWidth: 760 }}>
          {open.map((r) => <ReviewCard key={r.id} r={r} />)}
        </div>
      ) : (
        <Empty title="Nothing needs you right now">New questions arrive as transactions come in. You will get an email when there is one, and a phone notification once the app is on your phone.</Empty>
      )}

      {answered.length > 0 && (
        <div className="card flush" style={{ marginTop: 20, maxWidth: 760 }}>
          <div style={{ padding: '16px 20px 10px' }}><h2 className="h2">Recently answered</h2></div>
          <div className="rows">
            {answered.map((r) => (
              <div className="row" key={r.id} style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="sub">{r.question}</div>
                  <div className="small">{r.answer}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <Footnote>If you do not recognize a charge, contact the card issuer using the number on the back of the card. This app cannot dispute or block anything.</Footnote>
    </>
  )
}
