import { Check, CircleDashed, CircleHelp, Play } from 'lucide-react'
import Link from 'next/link'

import type { Stage } from '@/lib/money/roadmap'
import { getAnalysis, getSnapshot } from '@/lib/money/store'
import { usd } from '@/lib/money/util'

import { Card, Footnote, Meter, NothingYet, PageHead } from '../../_ui/kit'

export const metadata = { title: 'Wealth roadmap' }

const STATUS: Record<Stage['status'], { label: string; tone: string; icon: typeof Check }> = {
  done: { label: 'Done', tone: 'good', icon: Check },
  active: { label: 'Working on it now', tone: 'accent', icon: Play },
  next: { label: 'Up next', tone: '', icon: CircleDashed },
  unknown: { label: 'Need a number from you', tone: 'warn', icon: CircleHelp },
}

export default async function RoadmapPage() {
  const [a, snap] = await Promise.all([getAnalysis(), getSnapshot()])
  const head = (
    <PageHead eyebrow="Wealth roadmap" title="From here to wealthy, in order">
      One stage at a time. Each one makes the next one cheaper, which is why the order matters more than the speed.
    </PageHead>
  )
  if (a.empty) return <>{head}<NothingYet /></>

  const r = a.roadmap
  const report = snap.audits.find((x) => x.report)?.report ?? null

  return (
    <>
      {head}
      <div className="grid lg:grid-cols-[1.5fr_1fr]" style={{ gap: 16, alignItems: 'start' }}>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
          {r.stages.map((s, i) => {
            const st = STATUS[s.status]
            const on = s.status === 'active'
            return (
              <li key={s.id} className="card" style={on ? { borderColor: 'rgba(255,95,4,0.55)' } : undefined}>
                <div style={{ display: 'flex', gap: 14 }}>
                  <span aria-hidden style={{ flex: 'none', width: 34, height: 34, borderRadius: 17, display: 'grid', placeItems: 'center', background: s.status === 'done' ? 'rgba(83,197,86,0.15)' : on ? 'var(--m-accent)' : 'var(--m-raise)', color: s.status === 'done' ? 'var(--m-good)' : on ? 'var(--m-accent-ink)' : 'var(--m-ink2)' }}>
                    <st.icon size={17} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <h2 className="h2">{i + 1}. {s.title}</h2>
                      <span className={`pill ${st.tone}`}>{st.label}</span>
                    </div>
                    <p className="sub" style={{ marginTop: 6 }}>{s.why}</p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px', marginTop: 10 }} className="small">
                      <span>{s.metric}</span>
                      {s.eta && <span className="dim">{s.eta}</span>}
                    </div>
                    {s.progress != null && s.status !== 'done' && (
                      <div style={{ marginTop: 10 }}><Meter value={s.progress} label={`${s.title} progress`} color={on ? 'var(--m-accent)' : undefined} /></div>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>

        <div style={{ display: 'grid', gap: 16 }}>
          {r.tenYear && (
            <Card title="What the debt is costing your future" hint="The payments you make today, redirected the month the cards hit zero.">
              <div className="stat">{usd(r.freedMonthly)}<span className="sub" style={{ fontSize: 15, fontWeight: 500 }}> a month freed</span></div>
              <p className="sub" style={{ marginTop: 10 }}>
                Invested every month for ten years, that grows to between <strong style={{ color: 'var(--m-ink)' }}>{usd(r.tenYear.low)}</strong> and <strong style={{ color: 'var(--m-ink)' }}>{usd(r.tenYear.high)}</strong>.
              </p>
              <p className="small dim" style={{ marginTop: 8 }}>Range assumes {r.tenYear.lowRate}% to {r.tenYear.highRate}% average yearly growth. Real returns vary and can be negative in any given year.</p>
            </Card>
          )}
          {report?.wealthNote && <Card title="From your CFO"><p className="sub">{report.wealthNote}</p></Card>}
          {report && report.opportunities.length > 0 && (
            <Card title="Being missed right now">
              <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8 }} className="sub">{report.opportunities.map((o) => <li key={o}>{o}</li>)}</ul>
            </Card>
          )}
          <Card title="Raising income" hint="Cuts have a floor. Income does not.">
            {report && report.incomeIdeas.length > 0
              ? <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8 }} className="sub">{report.incomeIdeas.map((o) => <li key={o}>{o}</li>)}</ul>
              : <p className="sub">Tell me what you do for work in <Link href="/money/settings" style={{ textDecoration: 'underline' }}>Settings</Link> and the Monday report will include income ideas that fit it. Every extra $100 a month ends the debt {a.debtPlan.per100.months > 0 ? `${a.debtPlan.per100.months} month${a.debtPlan.per100.months === 1 ? '' : 's'} sooner` : 'sooner'} and saves {usd(a.debtPlan.per100.interest)} in interest.</p>}
          </Card>
        </div>
      </div>
      <Footnote>
        This is general education about the order of financial priorities, not personalized investment, tax or legal advice, and I am not a licensed advisor. It never names specific investments. For decisions about particular accounts or securities, talk to a fiduciary advisor.
      </Footnote>
    </>
  )
}
