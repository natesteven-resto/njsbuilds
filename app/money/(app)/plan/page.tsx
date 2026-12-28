import type { PlanGroup } from '@/lib/money/plan'
import { getAnalysis } from '@/lib/money/store'
import { fmtDay, usd } from '@/lib/money/util'

import { Card, Footnote, NothingYet, PageHead, SegBar } from '../../_ui/kit'

export const metadata = { title: 'Monthly plan' }

const GROUPS: { id: PlanGroup; name: string; color: string; blurb: string }[] = [
  { id: 'fixed', name: 'Fixed bills', color: 'var(--s1)', blurb: 'Same every month. Automate and forget.' },
  { id: 'essential', name: 'Living costs', color: 'var(--s2)', blurb: 'Needs whose size you control a little.' },
  { id: 'lifestyle', name: 'Lifestyle', color: 'var(--s3)', blurb: 'Wants. This is where the trims come from.' },
  { id: 'loans', name: 'Loan payments', color: 'var(--s4)', blurb: 'Installment loans at their scheduled amount.' },
  { id: 'card_minimums', name: 'Card minimums', color: 'var(--s5)', blurb: 'Required to stay current on every card.' },
  { id: 'extra_debt', name: 'Extra to debt', color: 'var(--s6)', blurb: 'The money that moves the debt-free date.' },
  { id: 'buffer', name: 'Cash buffer', color: 'var(--s7)', blurb: 'Until the buffer is full.' },
  { id: 'unassigned', name: 'Unassigned', color: '#5b6474', blurb: 'Not given a job yet.' },
]

export default async function PlanPage() {
  const a = await getAnalysis()
  const head = (
    <PageHead eyebrow="Monthly plan" title="Every dollar has a job">
      Your income, split by where it should go each month: what stays, what gets trimmed, and what goes at the debt.
    </PageHead>
  )
  if (a.empty) return <>{head}<NothingYet /></>
  const p = a.plan

  return (
    <>
      {head}
      {a.cashflow.basis < 1 && (
        <div className="card" role="note" style={{ marginBottom: 16 }}>
          <span className="sub">There is less than one full month of history so far, so these numbers are rough. They settle after the first full month arrives.</span>
        </div>
      )}
      {p.shortfall && (
        <div className="card" role="alert" style={{ marginBottom: 16, borderColor: 'rgba(244,124,124,0.45)' }}>
          <strong className="bad">▲ Spending is above income by {usd(-p.unassigned)} a month.</strong>{' '}
          <span className="sub">Until that closes, balances grow no matter which card is paid first. The cuts below are the fastest way to close it.</span>
        </div>
      )}

      <Card title={`${usd(p.income)} a month comes in. Here is where it goes.`} hint="The plan, not the past: targets after the trims you have agreed to." style={{ marginBottom: 16 }}>
        <SegBar label="Monthly plan by group" parts={GROUPS.map((g) => ({ name: g.name, value: Math.max(0, p.groupTotals[g.id]?.target ?? 0), color: g.color }))} />
      </Card>

      <div className="grid lg:grid-cols-3" style={{ gap: 16, marginBottom: 16 }}>
        <Card title="Cut" hint={p.freedUp > 0 ? `${usd(p.freedUp)} a month freed up` : 'Nothing marked yet'}>
          {p.cut.length ? (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
              {p.cut.map((c) => (
                <li key={c.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><strong>{c.label}</strong><span className="tnum good">{usd(c.monthly)}/mo</span></div>
                  <div className="small sub">{c.action}</div>
                </li>
              ))}
            </ul>
          ) : <p className="sub">Mark subscriptions as &quot;Cut it&quot; on the Leaks page and they appear here.</p>}
        </Card>
        <Card title="Keep" hint="Protected. The plan does not touch these.">
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {p.keep.slice(0, 10).map((k) => (
              <li key={k.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{k.label}</span><span className="tnum sub">{usd(k.monthly)}/mo</span></li>
            ))}
          </ul>
        </Card>
        <Card title="Automate" hint="Set these up once at your bank.">
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
            {p.automate.map((x) => (
              <li key={x.title}><strong>{x.title}</strong><div className="small sub">{x.detail}</div></li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="card flush" style={{ marginBottom: 16 }}>
        <div style={{ padding: '18px 20px 12px' }}>
          <h2 className="h2">Line by line</h2>
          <p className="sub small" style={{ marginTop: 3 }}>&quot;Now&quot; is your average over the last three full months. &quot;Plan&quot; is the target.</p>
        </div>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>Where it goes</th><th className="num">Now</th><th className="num">Plan</th><th className="num">Change</th></tr></thead>
            {GROUPS.filter((g) => p.lines.some((l) => l.group === g.id)).map((g) => (
              <tbody key={g.id}>
                <tr style={{ background: 'rgba(255,255,255,0.025)' }}>
                  <td><i aria-hidden style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: g.color, marginRight: 8 }} /><strong>{g.name}</strong> <span className="small dim">· {g.blurb}</span></td>
                  <td className="num"><strong>{usd(p.groupTotals[g.id].now)}</strong></td>
                  <td className="num"><strong>{usd(p.groupTotals[g.id].target)}</strong></td>
                  <td className="num">{change(p.groupTotals[g.id].target - p.groupTotals[g.id].now, g.id)}</td>
                </tr>
                {p.lines.filter((l) => l.group === g.id).map((l) => (
                  <tr key={l.id}>
                    <td style={{ paddingLeft: 32 }}>{l.label}{l.note && <div className="small dim">{l.note}</div>}</td>
                    <td className="num sub">{usd(l.now)}</td>
                    <td className="num">{usd(l.target)}</td>
                    <td className="num">{change(l.target - l.now, g.id)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tbody>
              <tr>
                <td><strong>Income</strong></td>
                <td className="num" /><td className="num"><strong>{usd(p.income)}</strong></td><td className="num" />
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {p.paydays.length > 0 && (
        <Card title="Paydays" hint="Schedule transfers for the day after each one, so the money has a job before it can be spent.">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3" style={{ gap: 12 }}>
            {p.paydays.map((d) => (
              <div key={d.label} style={{ padding: 14, borderRadius: 12, background: 'var(--m-raise)' }}>
                <div style={{ fontWeight: 600 }}>{d.label}</div>
                <div className="small sub">{usd(d.amount)} {d.cadence} · next around {fmtDay(d.nextDate)}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Footnote>
        Cash buffer target: {usd(p.bufferTarget)} (you have {usd(p.bufferNow)}). You can change the buffer, the extra debt payment and which debts the plan attacks in Settings.
      </Footnote>
    </>
  )
}

/** For spending groups, down is good. For debt and savings, up is good. */
function change(delta: number, group: PlanGroup) {
  if (Math.abs(delta) < 1) return <span className="dim">—</span>
  const upIsGood = group === 'extra_debt' || group === 'buffer'
  const good = upIsGood ? delta > 0 : delta < 0
  return <span className={good ? 'good' : 'sub'}>{delta < 0 ? '▼' : '▲'} {usd(Math.abs(delta))}</span>
}
