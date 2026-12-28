'use client'

import { useMemo, useState } from 'react'

import { type DebtInput, type PayoffResult, buildDebtPlan, simulate } from '@/lib/money/debt'
import { fmtDuration, fmtMonth, usd } from '@/lib/money/util'

import { LineChart } from '../../_ui/charts'
import { payoffLines } from '../../_ui/payoff'
import { ActionButton } from '../../_ui/shell'
import { savePayoffChoice } from '../../actions'

type Pick = 'recommended' | 'avalanche' | 'snowball'

const NAMES: Record<Pick, string> = {
  recommended: 'Recommended',
  avalanche: 'Highest rate first',
  snowball: 'Smallest balance first',
}

export function Destroyer({ debts, asOf, planExtra, habitsExtra, saved }: {
  debts: DebtInput[]
  asOf: string
  /** Extra per month in the current plan. */
  planExtra: number
  /** Extra per month at today's spending, with no trims. */
  habitsExtra: number
  saved: { extra: number | null; strategy: Pick }
}) {
  const [extra, setExtra] = useState(Math.round(planExtra / 25) * 25)
  const [pick, setPick] = useState<Pick>(saved.strategy)
  const top = Math.max(3000, Math.ceil((planExtra * 2) / 500) * 500)

  const plan = useMemo(() => buildDebtPlan(debts, extra, asOf, pick), [debts, extra, asOf, pick])
  const habits = useMemo(() => simulate(debts, plan.minimums + habitsExtra, 'hybrid', asOf), [debts, plan.minimums, habitsExtra, asOf])
  const chosen = plan.recommended
  const lines = payoffLines(chosen, habits, plan.minimumOnly, asOf)
  const options: [Pick, PayoffResult][] = [['recommended', plan.hybrid], ['avalanche', plan.avalanche], ['snowball', plan.snowball]]
  const vsMin = plan.minimumOnly.totalInterest - chosen.totalInterest
  const changed = extra !== Math.round(planExtra / 25) * 25 || pick !== saved.strategy

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card" style={{ padding: 24 }}>
        <div className="eyebrow">Debt-free date</div>
        <div className="hero" style={{ marginTop: 6 }}>{chosen.feasible ? fmtMonth(chosen.debtFreeDate) : 'Not at this payment'}</div>
        <p className="sub" style={{ marginTop: 10, maxWidth: 700 }}>
          {chosen.feasible
            ? <>{fmtDuration(chosen.months)} at <strong style={{ color: 'var(--m-ink)' }}>{usd(plan.monthlyBudget)} a month</strong> ({usd(plan.minimums)} in minimums plus {usd(extra)} extra). Total interest from here: {usd(chosen.totalInterest)}{plan.minimumOnly.feasible ? <>, which is {usd(vsMin)} less than paying minimums only.</> : '.'}</>
            : <>The payment does not cover the interest. Raise the extra amount until a date appears.</>}
        </p>

        <label className="field" style={{ marginTop: 22 }}>
          <span>Extra each month, on top of the {usd(plan.minimums)} in minimums: <strong style={{ color: 'var(--m-ink)', fontSize: 17 }}>{usd(extra)}</strong></span>
          <input type="range" min={0} max={top} step={25} value={extra} onChange={(e) => setExtra(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--m-accent)', height: 28 }} aria-valuetext={`${usd(extra)} extra a month`} />
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <button className={`btn sm${extra === 0 ? ' on' : ''}`} onClick={() => setExtra(0)}>Minimums only</button>
          <button className={`btn sm${extra === Math.round(habitsExtra / 25) * 25 ? ' on' : ''}`} onClick={() => setExtra(Math.round(habitsExtra / 25) * 25)}>Today&apos;s habits · {usd(habitsExtra)}</button>
          <button className={`btn sm${extra === Math.round(planExtra / 25) * 25 ? ' on' : ''}`} onClick={() => setExtra(Math.round(planExtra / 25) * 25)}>Your plan · {usd(planExtra)}</button>
        </div>

        <div style={{ marginTop: 24 }}>
          <LineChart series={lines.series} labels={lines.labels} steps={lines.steps} />
        </div>
        <p className="small sub" style={{ marginTop: 12 }}>
          Each extra $100 a month ends this {plan.per100.months > 0 ? `${fmtDuration(plan.per100.months)} sooner` : 'slightly sooner'} and saves {usd(plan.per100.interest)} in interest.
        </p>
        {changed && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
            <ActionButton className="btn primary" working="Saving…" run={() => savePayoffChoice(extra, pick)}>Make this my plan</ActionButton>
            {saved.extra != null && <ActionButton className="btn" working="Saving…" run={() => savePayoffChoice(null, 'recommended')}>Go back to automatic</ActionButton>}
          </div>
        )}
      </div>

      <div className="card flush">
        <div style={{ padding: '18px 20px 6px' }}>
          <h2 className="h2">Which order to pay them in</h2>
          <p className="sub small" style={{ marginTop: 3 }}>Same {usd(plan.monthlyBudget)} a month in every row. Only the order changes.</p>
        </div>
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>Strategy</th><th className="num">Debt-free</th><th className="num">Time</th><th className="num">Interest paid</th><th /></tr></thead>
            <tbody>
              {options.map(([k, r]) => (
                <tr key={k} style={pick === k ? { background: 'rgba(51,140,237,0.08)' } : undefined}>
                  <td><strong>{NAMES[k]}</strong></td>
                  <td className="num">{r.feasible ? fmtMonth(r.debtFreeDate) : 'Never'}</td>
                  <td className="num">{r.feasible ? fmtDuration(r.months) : '—'}</td>
                  <td className="num">{usd(r.totalInterest)}</td>
                  <td className="num"><button className={`btn sm${pick === k ? ' on' : ''}`} aria-pressed={pick === k} onClick={() => setPick(k)}>{pick === k ? 'Showing' : 'Show'}</button></td>
                </tr>
              ))}
              <tr>
                <td className="sub">Minimums only</td>
                <td className="num sub">{plan.minimumOnly.feasible ? fmtMonth(plan.minimumOnly.debtFreeDate) : 'Never'}</td>
                <td className="num sub">{plan.minimumOnly.feasible ? fmtDuration(plan.minimumOnly.months) : '—'}</td>
                <td className="num sub">{usd(plan.minimumOnly.totalInterest)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="sub" style={{ padding: '14px 20px 18px', borderTop: '1px solid var(--m-line)' }}>
          <strong style={{ color: 'var(--m-ink)' }}>Why this order. </strong>{plan.recommendedWhy}
        </p>
      </div>

      <div className="card flush">
        <div style={{ padding: '18px 20px 6px' }}>
          <h2 className="h2">The order, card by card</h2>
          <p className="sub small" style={{ marginTop: 3 }}>Pay the minimum on everything. All of the extra goes to the first card until it is gone, then rolls to the next.</p>
        </div>
        <div className="rows">
          {chosen.order.map((o, i) => {
            const d = debts.find((x) => x.id === o.id)
            if (!d) return null
            return (
              <div className="row" key={o.id} style={{ alignItems: 'flex-start' }}>
                <span aria-hidden style={{ flex: 'none', width: 28, height: 28, borderRadius: 14, background: i === 0 ? 'var(--m-accent)' : 'var(--m-raise)', color: i === 0 ? 'var(--m-accent-ink)' : 'var(--m-ink)', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700 }}>{i + 1}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{d.name} {i === 0 && <span className="pill accent" style={{ marginLeft: 6 }}>Send the extra here</span>}</div>
                  <div className="small sub">
                    {usd(d.balance)} at {d.apr}%{d.aprAssumed ? ' (assumed)' : ''}
                    {d.promoApr != null && d.promoEnds && d.promoEnds > asOf ? ` · ${d.promoApr}% promo until ${fmtMonth(d.promoEnds)}` : ''}
                    {' · '}minimum {usd(d.minPayment)}{d.minEstimated ? ' (estimated)' : ''}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontWeight: 600 }}>{fmtMonth(o.date)}</div>
                  <div className="small dim">{usd(o.interest)} interest</div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
