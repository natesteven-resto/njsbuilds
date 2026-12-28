import Link from 'next/link'

import type { Impact } from '@/lib/money/leaks'
import { subscriptions } from '@/lib/money/recurring'
import { getAnalysis } from '@/lib/money/store'
import { fmtMonth, usd } from '@/lib/money/util'

import { Footnote, NothingYet, PageHead, Stat } from '../../_ui/kit'
import { VerdictButtons } from '../../_ui/verdict'

export const metadata = { title: 'Money leaks' }

const IMPACT: Record<Impact, { label: string; tone: string }> = {
  none: { label: 'No lifestyle change', tone: 'good' },
  low: { label: 'Barely noticeable', tone: 'good' },
  medium: { label: 'Some change', tone: 'warn' },
  high: { label: 'A real change', tone: 'bad' },
}

export default async function LeaksPage({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const [a, sp] = await Promise.all([getAnalysis(), searchParams])
  const head = (
    <PageHead eyebrow="Money leaks" title="Where it is getting away">
      Every recurring charge, fee, habit and price increase the data shows, ranked by what it costs you in a year.
    </PageHead>
  )
  if (a.empty) return <>{head}<NothingYet /></>

  const easy = sp.sort === 'easy'
  const list = easy ? a.leaks.bestFirst : a.leaks.leaks
  const subs = subscriptions(a.streams).sort((x, y) => y.annual - x.annual)
  const subsYear = subs.reduce((s, x) => s + x.annual, 0)

  return (
    <>
      {head}
      <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: 12, marginBottom: 16 }}>
        <Stat label="Leaking each year" value={usd(a.leaks.totalAnnualCost)} tone="bad" note={`${a.leaks.leaks.length} leaks found`} />
        <Stat label="You could keep" value={usd(a.leaks.totalAnnualSaving)} note={`${usd(a.leaks.totalAnnualSaving / 12)} a month`} />
        <Stat label="Without changing how you live" value={usd(a.leaks.easyAnnualSaving)} tone="good" note="Fixes marked no or barely any change" />
        <Stat label="Subscriptions" value={`${usd(subsYear / 12)}/mo`} note={`${subs.length} active · ${usd(subsYear)} a year`} />
      </div>

      <div className="card flush" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px' }}>
          <h2 className="h2">{easy ? 'Most money for the least pain' : 'Ranked by yearly cost'}</h2>
          <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Sort order">
            <Link className={`btn sm${easy ? '' : ' on'}`} href="/money/leaks" aria-current={easy ? undefined : 'true'}>Biggest first</Link>
            <Link className={`btn sm${easy ? ' on' : ''}`} href="/money/leaks?sort=easy" aria-current={easy ? 'true' : undefined}>Easiest first</Link>
          </div>
        </div>
        <div className="rows" style={{ borderTop: '1px solid var(--m-line)' }}>
          {list.map((l, i) => (
            <div key={l.id} className="row" style={{ alignItems: 'flex-start' }}>
              <span className="dim tnum" style={{ flex: 'none', width: 22, fontWeight: 700, paddingTop: 1 }}>{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <strong>{l.title}</strong>
                  <span className={`pill ${IMPACT[l.impact].tone}`}>{IMPACT[l.impact].label}</span>
                  {l.confidence === 'low' && <span className="pill">Worth checking</span>}
                  {l.overlap && <span className="pill warn">Overlaps {l.overlap}</span>}
                </div>
                <p className="sub small" style={{ marginTop: 4 }}>{l.detail}</p>
                <p className="small" style={{ marginTop: 6 }}><span className="dim">Fix: </span>{l.action}</p>
                {l.kind === 'subscription' && l.merchantKey && (
                  <div style={{ marginTop: 10 }}><VerdictButtons merchantKey={l.merchantKey} label={l.title} verdict={l.verdict} /></div>
                )}
              </div>
              <div style={{ textAlign: 'right', flex: 'none' }}>
                <div className="tnum" style={{ fontWeight: 700, fontSize: 16 }}>{usd(l.annualSaving)}</div>
                <div className="small dim">saved a year</div>
                {Math.abs(l.annualCost - l.annualSaving) > 1 && <div className="small dim">of {usd(l.annualCost)}</div>}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card flush">
        <div style={{ padding: '18px 20px 12px' }}>
          <h2 className="h2">Every subscription</h2>
          <p className="sub small" style={{ marginTop: 3 }}>Found from charges that repeat on a schedule. Mark each one so the plan and the Monday report know your decision.</p>
        </div>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>Subscription</th><th className="num">Each month</th><th className="num">Each year</th><th>Since</th><th>Your call</th></tr></thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{s.label}</strong>
                    {s.priceChange && <div className="small warn">▲ Went from {usd(s.priceChange.from, { cents: true })} to {usd(s.priceChange.to, { cents: true })}</div>}
                    {s.cadence !== 'monthly' && <div className="small dim">Billed {s.cadence}</div>}
                  </td>
                  <td className="num">{usd(s.monthly, { cents: true })}</td>
                  <td className="num">{usd(s.annual)}</td>
                  <td className="sub" style={{ whiteSpace: 'nowrap' }}>{fmtMonth(s.firstDate)}</td>
                  <td><VerdictButtons merchantKey={s.merchantKey} label={s.label} verdict={s.verdict} /></td>
                </tr>
              ))}
              {!subs.length && <tr><td colSpan={5} className="sub">No repeating charges found yet. They show up after two or three billing cycles of history.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <Footnote>
        Savings are estimates from your own history: a habit&apos;s number assumes trimming it, not ending it. Marking something &quot;Cut it&quot; moves its cost into your debt payment in the plan; cancelling the service itself is done with the merchant.
      </Footnote>
    </>
  )
}
