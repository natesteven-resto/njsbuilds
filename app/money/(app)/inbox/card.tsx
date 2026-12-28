'use client'

import { useState } from 'react'

import { CATEGORIES } from '@/lib/money/categories'
import type { ReviewReason } from '@/lib/money/types'

import { ActionButton } from '../../_ui/shell'
import { answerReview, dismissReview } from '../../actions'

export interface ReviewView {
  id: string
  reason: ReviewReason
  question: string
  detail: string
  merchant: string
  amount: string
  when: string
  account: string
  category: string
  categoryLabel: string
}

const TAG: Record<ReviewReason, string> = {
  fee: 'Fee',
  duplicate: 'Possible double charge',
  price_increase: 'Price went up',
  new_recurring: 'New subscription',
  large: 'Large charge',
  new_merchant: 'New place',
  uncategorized: 'Unknown',
}

export function ReviewCard({ r }: { r: ReviewView }) {
  const [category, setCategory] = useState(r.category)
  const [note, setNote] = useState('')
  const [quiet, setQuiet] = useState(false)
  const changedCat = category !== r.category
  const send = (answer: string, extra: { verdict?: 'keep' | 'cut' | 'cancelled' } = {}) => () =>
    answerReview({ reviewId: r.id, answer: note.trim() ? `${answer}. ${note.trim()}` : answer, ...(changedCat ? { category } : {}), ...(quiet ? { quiet: true } : {}), ...extra })

  const recurring = r.reason === 'price_increase' || r.reason === 'new_recurring'
  const asksWhat = r.reason === 'large' || r.reason === 'new_merchant' || r.reason === 'uncategorized'

  return (
    <article className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <span className="pill accent">{TAG[r.reason]}</span>
          <h2 className="h2" style={{ marginTop: 10 }}>{r.question}</h2>
          <p className="sub small" style={{ marginTop: 4 }}>{r.detail}</p>
        </div>
        <div style={{ textAlign: 'right', flex: 'none' }}>
          <div className="stat" style={{ fontSize: 22 }}>{r.amount}</div>
          <div className="small dim">{r.when}</div>
        </div>
      </div>
      <div className="small sub" style={{ marginTop: 10 }}>{r.merchant} · {r.account} · filed under {r.categoryLabel}</div>

      {asksWhat && (
        <div className="grid sm:grid-cols-2" style={{ gap: 12, marginTop: 16 }}>
          <label className="field">
            <span>What kind of spending is it?</span>
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Note for your CFO (optional)</span>
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. furnace repair, one time" />
          </label>
        </div>
      )}
      {!asksWhat && (
        <label className="field" style={{ marginTop: 16 }}>
          <span>Note (optional)</span>
          <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Anything worth remembering about this" />
        </label>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
        {recurring && (
          <>
            <ActionButton className="btn primary" run={send('Keeping it', { verdict: 'keep' })}>Keep it</ActionButton>
            <ActionButton className="btn" run={send('Cutting it', { verdict: 'cut' })}>Cut it</ActionButton>
            <ActionButton className="btn" run={send('Already cancelled', { verdict: 'cancelled' })}>Already cancelled</ActionButton>
          </>
        )}
        {r.reason === 'duplicate' && (
          <>
            <ActionButton className="btn primary" run={send('Both charges are real')}>Both are real</ActionButton>
            <ActionButton className="btn" run={send('One is a mistake; disputing it with the card')}>One is a mistake</ActionButton>
          </>
        )}
        {r.reason === 'fee' && (
          <>
            <ActionButton className="btn primary" run={send('Calling to get it waived')}>I&apos;ll ask them to waive it</ActionButton>
            <ActionButton className="btn" run={send('Expected fee')}>It was expected</ActionButton>
          </>
        )}
        {asksWhat && (
          <>
            <ActionButton className="btn primary" run={send(changedCat ? 'Recategorized' : 'Looks right')}>{changedCat ? 'Save' : 'Looks right'}</ActionButton>
            <ActionButton className="btn" run={send('Did not recognize this charge')}>I don&apos;t recognize it</ActionButton>
          </>
        )}
        <ActionButton className="btn ghost" run={() => dismissReview(r.id)}>Skip</ActionButton>
      </div>
      {asksWhat && (
        <label className="small sub" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, cursor: 'pointer' }}>
          <input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--m-accent)' }} />
          Don&apos;t ask me about {r.merchant} again
        </label>
      )}
    </article>
  )
}
