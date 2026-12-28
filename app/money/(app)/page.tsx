import { ArrowRight } from 'lucide-react'
import Link from 'next/link'

import { catLabel } from '@/lib/money/categories'
import { getAnalysis, getSnapshot } from '@/lib/money/store'
import type { CategoryId } from '@/lib/money/types'
import { addDays, fmtDay, fmtDuration, fmtMonth, usd } from '@/lib/money/util'

import { Columns, LineChart } from '../_ui/charts'
import { Bars, Card, Delta, NothingYet, PageHead, Spark, Stat } from '../_ui/kit'
import { payoffLines } from '../_ui/payoff'

const VERDICT = {
  ahead: { label: 'Ahead of plan', tone: 'good' },
  on_track: { label: 'On track', tone: 'good' },
  slipping: { label: 'Slipping', tone: 'warn' },
  off_track: { label: 'Off track', tone: 'bad' },
} as const

export default async function Overview() {
  const [a, snap] = await Promise.all([getAnalysis(), getSnapshot()])
  if (a.empty) {
    return (
      <>
        <PageHead eyebrow="Overview" title="Welcome. Let's get your accounts in." />
        <NothingYet />
      </>
    )
  }

  const rec = a.debtPlan.recommended
  const debtFree = a.cardDebt <= 0.5
  const lines = payoffLines(rec, a.debtPlanNow.recommended, a.debtPlan.minimumOnly, a.asOf)
  const audit = snap.audits.find((x) => x.report)
  const report = audit?.report ?? null
  const monthAgo = [...snap.history].reverse().find((h) => h.date <= addDays(a.asOf, -30))
  const months = a.cashflow.months.filter((m) => !m.partial).slice(-6)
  const paidDown = a.peakCardDebt > 0 ? 1 - a.cardDebt / a.peakCardDebt : 0

  return (
    <>
      <div className="card" style={{ padding: 24, marginBottom: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 8 }}>
          <span className="eyebrow">{debtFree ? 'Card debt' : 'Debt-free date'}</span>
          {report && <span className={`pill ${VERDICT[report.verdict].tone}`}>{VERDICT[report.verdict].label}</span>}
        </div>
        <div className="hero">{debtFree ? 'Paid off' : rec.feasible ? fmtMonth(rec.debtFreeDate) : 'Not yet in sight'}</div>
        <p className="sub" style={{ marginTop: 10, maxWidth: 680 }}>
          {debtFree
            ? 'No balances on any card. Everything that went to payments is yours to direct.'
            : rec.feasible
              ? <>{fmtDuration(rec.months)} from now, paying <strong style={{ color: 'var(--m-ink)' }}>{usd(a.debtPlan.monthlyBudget)} a month</strong> toward {usd(a.cardDebt)} across {a.cardDebts.length} card{a.cardDebts.length === 1 ? '' : 's'}. Until then the balances cost about {usd(a.debtPlan.annualInterest / 12)} a month in interest.</>
              : <>At {usd(a.debtPlan.monthlyBudget)} a month the balances grow faster than they are paid. The payment has to rise above the {usd(a.debtPlan.annualInterest / 12)} a month of interest first.</>}
        </p>
        {!debtFree && (
          <div style={{ marginTop: 22 }}>
            <LineChart series={lines.series} labels={lines.labels} steps={lines.steps} />
          </div>
        )}
        <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link className="btn primary" href="/money/debt">Open the payoff plan <ArrowRight size={16} aria-hidden /></Link>
          <Link className="btn" href="/money/leaks">Find more to send</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: 12, marginBottom: 16 }}>
        <Stat label="Card debt" value={usd(a.cardDebt)} note={monthAgo ? <Delta value={a.cardDebt - monthAgo.debt} goodWhenDown suffix="in 30 days" /> : `${Math.round(paidDown * 100)}% below its peak`}>
          <Spark values={snap.history.slice(-90).map((h) => h.debt)} label="Card debt over the last 90 days" />
        </Stat>
        <Stat label="Cash on hand" value={usd(a.cash)} note={`Buffer target ${usd(a.plan.bufferTarget)}`} />
        <Stat
          label="Left over each month"
          value={usd(a.cashflow.avg.net)}
          tone={a.cashflow.avg.net < 0 ? 'bad' : undefined}
          note={a.cashflow.basis ? `${usd(a.cashflow.avg.income)} in, ${usd(a.cashflow.avg.spend)} out` : 'Needs one full month of history'}
        />
        <Stat label="Lost to interest and fees" value={`${usd(a.cashflow.avg.interest + a.cashflow.avg.fees)}/mo`} tone="bad" note={`${usd((a.cashflow.avg.interest + a.cashflow.avg.fees) * 12)} a year`} />
      </div>

      <div className="grid lg:grid-cols-2" style={{ gap: 16, marginBottom: 16 }}>
        <Card title={report ? report.headline : 'Your first report'} hint={audit ? `Report for the week ending ${fmtDay(audit.periodEnd)}${audit.status === 'sample' ? ' · sample' : ''}` : 'Runs every Monday morning, or whenever you ask.'} right={<Link className="btn sm" href="/money/audits">Open</Link>}>
          {report ? (
            <>
              <p className="sub">{report.summary}</p>
              <ol style={{ margin: '14px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 10 }}>
                {report.actions.slice(0, 3).map((x, i) => (
                  <li key={x.title} style={{ display: 'flex', gap: 12 }}>
                    <span aria-hidden style={{ flex: 'none', width: 24, height: 24, borderRadius: 12, background: 'var(--m-raise)', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700 }}>{i + 1}</span>
                    <span><strong>{x.title}</strong>{x.monthlyImpact ? <span className="good"> {usd(x.monthlyImpact)}/mo</span> : null}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : <p className="sub">Once a report has run, the three things to do this week show up here.</p>}
        </Card>

        <Card title="What's this?" hint={a.openReviews.length ? `${a.openReviews.length} charge${a.openReviews.length === 1 ? '' : 's'} I need you to look at` : 'Nothing needs you right now.'} right={<Link className="btn sm" href="/money/inbox">Answer</Link>}>
          {a.openReviews.length ? (
            <div className="rows" style={{ margin: '0 -20px -8px' }}>
              {a.openReviews.slice(0, 4).map((r) => (
                <Link key={r.id} href="/money/inbox" className="row" style={{ padding: '11px 20px' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>{r.question}</span>
                  <ArrowRight size={16} color="var(--m-ink3)" aria-hidden />
                </Link>
              ))}
            </div>
          ) : <p className="sub">When a charge looks new, doubled, bigger than usual or like a fee, it lands here with one-tap answers.</p>}
        </Card>
      </div>

      <div className="grid lg:grid-cols-2" style={{ gap: 16, marginBottom: 16 }}>
        <Card title="Biggest leaks" hint={`${usd(a.leaks.totalAnnualSaving)} a year you could keep. ${usd(a.leaks.easyAnnualSaving)} of it without changing how you live.`} right={<Link className="btn sm" href="/money/leaks">All {a.leaks.leaks.length}</Link>}>
          <Bars rows={a.leaks.leaks.slice(0, 6).map((l) => ({ label: l.title, value: l.annualSaving, href: '/money/leaks' }))} format={(n) => `${usd(n)}/yr`} />
        </Card>
        <Card title="Money in, money out" hint="Full months only. Card payments and transfers between your own accounts are not counted as spending.">
          {months.length ? (
            <Columns
              series={[{ name: 'Income', color: 'var(--s1)' }, { name: 'Spending', color: 'var(--s2)' }]}
              groups={months.map((m) => ({ label: fmtMonth(`${m.month}-01`).slice(0, 3), note: m.month.slice(0, 4), values: [m.income, m.spend] }))}
            />
          ) : <p className="sub">This fills in after the first full month of history arrives.</p>}
        </Card>
      </div>

      <Card title="This week" hint={`${fmtDay(a.week.start)} to ${fmtDay(a.week.end)} · ${a.week.count} purchases`} right={<Link className="btn sm" href="/money/activity">All transactions</Link>}>
        <div className="grid lg:grid-cols-[240px_1fr]" style={{ gap: 24 }}>
          <div>
            <div className="stat">{usd(a.week.spend)}</div>
            <div className="small" style={{ marginTop: 4 }}><Delta value={a.week.spend - a.week.prevSpend} goodWhenDown suffix="vs last week" /></div>
          </div>
          <Bars rows={a.week.topCategories.filter((c) => c.amount > 0).map((c) => ({ label: catLabel(c.category as CategoryId), value: c.amount }))} />
        </div>
      </Card>
    </>
  )
}
