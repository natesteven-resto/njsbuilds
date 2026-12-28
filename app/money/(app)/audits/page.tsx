import Link from 'next/link'

import { getSnapshot } from '@/lib/money/store'
import { fmtDay, usd } from '@/lib/money/util'

import { Card, Empty, Footnote, PageHead } from '../../_ui/kit'
import { RunAudit } from './run'

export const metadata = { title: 'Weekly report' }

const VERDICT = {
  ahead: { label: 'Ahead of plan', tone: 'good' },
  on_track: { label: 'On track', tone: 'good' },
  slipping: { label: 'Slipping', tone: 'warn' },
  off_track: { label: 'Off track', tone: 'bad' },
} as const

const List = ({ items }: { items: string[] }) => (
  <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8 }} className="sub">{items.map((x) => <li key={x}>{x}</li>)}</ul>
)

export default async function AuditsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const [snap, sp] = await Promise.all([getSnapshot(), searchParams])
  const withReport = snap.audits.filter((x) => x.report)
  const audit = withReport.find((x) => x.id === sp.id) ?? withReport[0]
  const r = audit?.report

  const head = (
    <PageHead
      eyebrow="Weekly report"
      title={r ? r.headline : 'Your Monday report'}
      right={<RunAudit />}
    >
      {audit
        ? <>Week ending {fmtDay(audit.periodEnd)} · {audit.status === 'sample' ? 'sample report' : audit.kind === 'weekly' ? 'Monday audit' : 'run by you'}{audit.model ? ' · written by your AI CFO' : audit.status !== 'sample' ? ' · written from the rules, without AI' : ''}</>
        : 'Every Monday morning the app pulls the week\u2019s transactions, re-runs every number, and writes you a plain-English review.'}
    </PageHead>
  )

  if (!r || !audit) {
    return (
      <>
        {head}
        <Empty title="No report yet">Connect an account, then run an audit. After that one arrives by email every Monday.</Empty>
      </>
    )
  }

  return (
    <>
      {head}
      {audit.error && audit.status !== 'sample' && (
        <div className="card" role="note" style={{ marginBottom: 16, borderColor: 'rgba(251,179,21,0.4)' }}>
          <span className="warn">⚠ The AI step did not finish this time</span> <span className="sub">({audit.error}). This report was written from the rules instead, so the numbers are right but the commentary is plainer.</span>
        </div>
      )}
      <div className="grid lg:grid-cols-[1.6fr_1fr]" style={{ gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 16 }}>
          <Card>
            <span className={`pill ${VERDICT[r.verdict].tone}`}>{VERDICT[r.verdict].label}</span>
            <p style={{ marginTop: 12, fontSize: 16 }}>{r.summary}</p>
          </Card>

          <Card title="Do this week" hint="In this order.">
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 16 }}>
              {r.actions.map((x, i) => (
                <li key={x.title} style={{ display: 'flex', gap: 14 }}>
                  <span aria-hidden style={{ flex: 'none', width: 28, height: 28, borderRadius: 14, background: i === 0 ? 'var(--m-accent)' : 'var(--m-raise)', color: i === 0 ? 'var(--m-accent-ink)' : 'var(--m-ink)', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700 }}>{i + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <strong>{x.title}</strong>
                      {x.monthlyImpact ? <span className="pill good">{usd(x.monthlyImpact)}/mo</span> : null}
                      <span className="pill">{x.effort === 'minutes' ? 'A few minutes' : x.effort === 'an hour' ? 'About an hour' : 'Ongoing habit'}</span>
                    </div>
                    <p className="sub" style={{ marginTop: 4 }}>{x.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <Card title="What it is costing you" hint="Leaks and mistakes, most expensive first.">
            <div style={{ display: 'grid', gap: 14 }}>
              {r.problems.map((p) => (
                <div key={p.title} style={{ display: 'flex', gap: 14, justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}><strong>{p.title}</strong><p className="sub small" style={{ marginTop: 3 }}>{p.detail}</p></div>
                  {p.annualCost != null && <div style={{ textAlign: 'right', flex: 'none' }}><div className="tnum" style={{ fontWeight: 700 }}>{usd(p.annualCost)}</div><div className="small dim">a year</div></div>}
                </div>
              ))}
            </div>
          </Card>

          <Card title="The debt strategy" right={<Link className="btn sm" href="/money/debt">Open the plan</Link>}>
            <p className="sub">{r.debtNote}</p>
          </Card>
        </div>

        <div style={{ display: 'grid', gap: 16 }}>
          {r.wins.length > 0 && <Card title="What went right"><List items={r.wins} /></Card>}
          {r.opportunities.length > 0 && <Card title="Being missed"><List items={r.opportunities} /></Card>}
          {r.wealthNote && <Card title="After the debt" right={<Link className="btn sm" href="/money/roadmap">Roadmap</Link>}><p className="sub">{r.wealthNote}</p></Card>}
          {r.incomeIdeas.length > 0 && <Card title="Raising income"><List items={r.incomeIdeas} /></Card>}
          {r.questions.length > 0 && <Card title="I need from you" right={<Link className="btn sm" href="/money/inbox">Inbox</Link>}><List items={r.questions} /></Card>}
          {withReport.length > 1 && (
            <div className="card flush">
              <div style={{ padding: '16px 20px 10px' }}><h2 className="h2">Earlier reports</h2></div>
              <div className="rows">
                {withReport.map((x) => (
                  <Link key={x.id} href={`/money/audits?id=${x.id}`} className="row" aria-current={x.id === audit.id ? 'true' : undefined} style={x.id === audit.id ? { background: 'var(--m-raise)' } : undefined}>
                    <span className="dim tnum" style={{ flex: 'none', width: 56 }}>{fmtDay(x.periodEnd)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>{x.report?.headline}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <Footnote>
        The numbers come from your bank data and the app&apos;s own math; the AI writes the commentary and priorities. It is budgeting and debt guidance, not licensed investment, tax or legal advice.
      </Footnote>
    </>
  )
}
