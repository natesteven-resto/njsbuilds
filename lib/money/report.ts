/**
 * Money — a rule-based weekly report built straight from the numbers.
 *
 * Used for the sample data preview, and as the fallback when the AI audit is
 * unavailable, so Monday always produces something useful.
 */

import type { Analysis } from './analyze'
import { catLabel } from './categories'
import type { AuditReport, CategoryId } from './types'
import { fmtDuration, fmtMonth, usd } from './util'

export function draftReport(a: Analysis): AuditReport {
  const rec = a.debtPlan.recommended
  const now = a.debtPlanNow.recommended
  const monthsSaved = now.feasible && rec.feasible ? Math.max(0, now.months - rec.months) : 0
  const top = a.leaks.bestFirst.filter((l) => l.kind !== 'interest').slice(0, 3)
  const [first, second] = a.debtPlan.attackOrder
  const quick = !!first && !!second && first.balance <= a.plan.extraDebt
  const target = quick ? second : first
  const weekDelta = a.week.spend - a.week.prevSpend

  const verdict: AuditReport['verdict'] =
    a.cardDebt <= 0.5 ? 'ahead' : a.plan.shortfall ? 'off_track' : a.plan.extraDebtNow <= 0 ? 'slipping' : 'on_track'

  const wins: string[] = []
  if (a.cashflow.avg.net > 0) wins.push(`You bring in ${usd(a.cashflow.avg.net)} a month more than you spend. The income to fix this is already there.`)
  if (weekDelta < -25) wins.push(`Spending this week was ${usd(-weekDelta)} lower than the week before.`)
  if (a.plan.bufferNow >= a.plan.bufferTarget) wins.push(`Your cash buffer is full at ${usd(a.plan.bufferNow)}.`)
  if (!wins.length) wins.push('Everything is now tracked in one place. That is the step most people never take.')

  const problems: AuditReport['problems'] = []
  if (a.debtPlan.annualInterest > 0) {
    problems.push({
      title: `Interest is costing ${usd(a.debtPlan.annualInterest / 12)} a month`,
      detail: `${usd(a.cardDebt)} on cards at an average ${a.debtPlan.weightedApr}%. On minimum payments alone this takes ${a.debtPlan.minimumOnly.feasible ? fmtDuration(a.debtPlan.minimumOnly.months) : 'more than 50 years'} and ${usd(a.debtPlan.minimumOnly.totalInterest)} in interest.`,
      annualCost: a.debtPlan.annualInterest,
    })
  }
  for (const l of top) problems.push({ title: l.title, detail: l.detail, annualCost: l.annualCost })

  const actions: AuditReport['actions'] = []
  const idle = a.leaks.leaks.find((l) => l.kind === 'idle_cash')
  if (idle) actions.push({ title: 'Move idle cash to the most expensive card', detail: idle.action, monthlyImpact: Math.round(idle.annualSaving / 12), effort: 'minutes' })
  if (target && a.plan.extraDebt > 0) {
    actions.push({
      title: `Send ${usd(a.plan.extraDebt)} extra to ${target.name} every month`,
      detail: `${quick ? `Pay off ${first.name} (${usd(first.balance)}) first, in one payment. After that, ` : ''}${target.name} is the plan's priority at ${target.apr}%. Schedule the payment for the day after payday.`,
      monthlyImpact: a.plan.extraDebt,
      effort: 'minutes',
    })
  }
  for (const l of a.leaks.bestFirst.filter((x) => x.kind !== 'interest' && x.kind !== 'idle_cash').slice(0, 3)) {
    actions.push({
      title: l.kind === 'subscription' ? `Decide on ${l.title}` : l.title,
      detail: l.action,
      monthlyImpact: Math.round(l.annualSaving / 12),
      effort: l.impact === 'none' ? 'minutes' : l.impact === 'low' ? 'an hour' : 'ongoing',
    })
  }

  const debtNote = a.cardDebt <= 0.5
    ? 'No card balances. The payoff plan is complete.'
    : rec.feasible
      ? `At ${usd(a.debtPlan.monthlyBudget)} a month you are debt-free in ${fmtMonth(rec.debtFreeDate)} (${fmtDuration(rec.months)}), paying ${usd(rec.totalInterest)} in interest. ${monthsSaved > 0 ? `The trims in your plan are worth ${fmtDuration(monthsSaved)} of that. ` : ''}${a.debtPlan.recommendedWhy}`
      : 'At the current payment the balances never reach zero. The payment has to rise above the monthly interest first.'

  const headline = a.cardDebt <= 0.5
    ? 'Card debt is gone.'
    : rec.feasible
      ? `Debt-free by ${fmtMonth(rec.debtFreeDate)} if you hold the plan.`
      : 'The balances are growing faster than the payments.'

  const opportunities: string[] = []
  for (const d of a.debtPlan.debts) {
    if (d.promoEnds && d.promoApr != null && d.promoEnds > a.asOf) {
      opportunities.push(`${d.name} is at ${d.promoApr}% until ${fmtMonth(d.promoEnds)}, then ${d.apr}%. Clearing its ${usd(d.balance)} before then avoids that rate entirely.`)
    }
  }
  if (a.debtPlan.hasAssumedApr) opportunities.push('At least one card has no interest rate on file, so a typical rate was assumed. Enter the real rate from your statement and the payoff order may change.')
  for (const l of a.leaks.leaks.filter((x) => x.kind === 'bill_shop').slice(0, 2)) opportunities.push(`${l.title}. ${l.action}`)
  const match = a.roadmap.stages.find((s) => s.id === 'match')
  if (match && match.status === 'unknown') opportunities.push('I do not know whether your employer matches retirement contributions. If it does and you are not getting all of it, that is the one thing worth funding before extra debt payments.')

  const free = a.roadmap.freedMonthly
  const ten = a.roadmap.tenYear
  const wealthNote = a.cardDebt <= 0.5
    ? 'With the cards at zero, the order is: hold a full emergency fund, capture any employer match, then put a fixed share of every paycheck into retirement accounts before it reaches checking.'
    : `The month the last card is paid, ${usd(free)} a month is free that today goes to card payments. The order from there: finish a full emergency fund, capture any employer match, then send the rest to retirement accounts automatically.${ten ? ` Invested for ten years, ${usd(free)} a month grows to somewhere between ${usd(ten.low)} and ${usd(ten.high)} (assuming ${ten.lowRate}% to ${ten.highRate}% a year, which is not guaranteed).` : ''}`

  const topCat = a.week.topCategories[0]
  return {
    headline,
    verdict,
    summary: `This week you spent ${usd(a.week.spend)} across ${a.week.count} transactions${topCat ? `, most of it on ${catLabel(topCat.category as CategoryId).toLowerCase()} (${usd(topCat.amount)})` : ''}. ${weekDelta >= 0 ? `That is ${usd(weekDelta)} more` : `That is ${usd(-weekDelta)} less`} than the week before. Total card debt is ${usd(a.cardDebt)}.`,
    wins,
    problems,
    actions,
    debtNote,
    opportunities,
    wealthNote,
    incomeIdeas: [],
    questions: a.openReviews.slice(0, 5).map((r) => r.question),
  }
}
