import Link from 'next/link'

import { getAnalysis, getSnapshot } from '@/lib/money/store'
import { usd } from '@/lib/money/util'

import { Empty, Footnote, NothingYet, PageHead } from '../../_ui/kit'
import { Destroyer } from './destroyer'

export const metadata = { title: 'Debt destroyer' }

export default async function DebtPage() {
  const [a, snap] = await Promise.all([getAnalysis(), getSnapshot()])
  const head = (
    <PageHead eyebrow="Debt destroyer" title="The fastest way out">
      Every balance, its rate, and the order that gets you to zero for the least interest. Move the slider to see what any payment buys.
    </PageHead>
  )
  if (a.empty) return <>{head}<NothingYet /></>
  if (!a.debtPlan.debts.length) {
    return (
      <>
        {head}
        <Empty title="No balances to pay down" action={<Link className="btn" href="/money/roadmap">See what comes next</Link>}>
          None of your connected cards carries a balance. The roadmap shows where that money should go now.
        </Empty>
      </>
    )
  }

  return (
    <>
      {head}
      {a.debtPlan.hasAssumedApr && (
        <div className="card" role="note" style={{ marginBottom: 16, borderColor: 'rgba(251,179,21,0.4)' }}>
          <strong className="warn">⚠ Some rates are a guess.</strong>{' '}
          <span className="sub">At least one card did not report its interest rate, so a typical 24.99% was used. Enter the real rate from the statement and the order below may change.</span>{' '}
          <Link href="/money/accounts" style={{ textDecoration: 'underline' }}>Add the rates</Link>
        </div>
      )}
      <Destroyer
        debts={a.debtPlan.debts}
        asOf={a.asOf}
        planExtra={a.plan.extraDebt}
        habitsExtra={a.plan.extraDebtNow}
        saved={{ extra: snap.profile.extraDebtMonthly, strategy: snap.profile.strategy }}
      />
      <Footnote>
        The plan extra of {usd(a.plan.extraDebt)} a month comes from your monthly plan: what is left after bills, living costs and the trims you have agreed to.
        Payoff dates assume the rates and minimums above stay as they are and that no new balances are added. This app reads your accounts; you make the payments yourself.
      </Footnote>
    </>
  )
}
