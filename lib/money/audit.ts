/**
 * Money — the weekly audit. Server only.
 *
 * Order of work: pull fresh bank data, run the engines, hand the resulting
 * fact sheet to Claude to interpret, save the report, tell the owner.
 * If the AI step fails for any reason, the rule-based report is saved instead,
 * so Monday always produces something.
 */

import 'server-only'

import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'

import { analyze } from './analyze'
import { moneyTz } from './config'
import { addNotification, insertAudit, loadLiveSnapshot } from './db'
import { type Facts, buildFacts } from './facts'
import { emailReport, recipient } from './notify'
import { draftReport } from './report'
import { type SyncResult, syncAll } from './sync'
import type { AuditReport } from './types'
import { todayIn } from './util'

const MODEL = 'claude-opus-5-6'

const Report = z.object({
  headline: z.string().describe('One sentence, under 90 characters: the single most important thing this week.'),
  verdict: z.enum(['ahead', 'on_track', 'slipping', 'off_track']).describe('Where they stand against the goal of clearing card debt.'),
  summary: z.string().describe('Three to five sentences: what happened this week, what changed since the last report, and where things stand.'),
  wins: z.array(z.string()).describe('What went right. Real ones only; an empty list is fine.'),
  problems: z.array(z.object({
    title: z.string(),
    detail: z.string(),
    annualCost: z.number().nullable().describe('Yearly cost in dollars from the fact sheet, or null when there is no figure.'),
  })).describe('Money leaks and mistakes, most expensive first.'),
  actions: z.array(z.object({
    title: z.string().describe('An instruction that can be done, naming the card, merchant or amount.'),
    detail: z.string().describe('Why this one, and exactly how.'),
    monthlyImpact: z.number().nullable().describe('Dollars a month it frees up or saves, or null.'),
    effort: z.enum(['minutes', 'an hour', 'ongoing']),
  })).describe('What to do this week, in the order to do it. Three to six.'),
  debtNote: z.string().describe('The payoff strategy and the reasoning behind it: which debt first and why, the date, what moves the date.'),
  opportunities: z.array(z.string()).describe('Things being missed: money left on the table, deadlines coming up, unknowns worth closing.'),
  wealthNote: z.string().describe('What comes after the debt: the order of operations for building wealth from where they are.'),
  incomeIdeas: z.array(z.string()).describe('Concrete ways to raise income that fit what is known about them. Empty when nothing is known.'),
  questions: z.array(z.string()).describe('What you need from them to give better advice next week.'),
})

const SYSTEM = `You are the personal CFO inside a private money app that one person uses for their own household. Each Monday, or whenever they press the button, you review their finances and write the report they will read on their phone.

About the reader. They earn a good income, have built up credit card debt, and want it gone as fast as is realistic. That goal is the lens for the whole report. They asked for a CFO who is on their side and does not soften things: say what is wrong, what it costs, and exactly what to do about it. They are not a finance professional, so use plain words and define anything they might not know.

What you are given. A JSON fact sheet the app computed from their bank feeds. The app has already done the arithmetic: the payoff simulations, the recurring-charge detection, the leak ranking and the monthly plan are in there. Treat those numbers as correct. Every dollar amount, date and rate you write has to come from the fact sheet, or be simple arithmetic on figures in it (a monthly amount times twelve, a difference between two balances). If something you need is missing, such as an interest rate marked as assumed or no employer match on file, say that it is missing and ask for it in "questions" instead of filling the gap with a guess.

What makes the report worth reading. The app can list findings; it cannot judge them. That is your part: which of the findings matter most this week, what the week's transactions show about habits, what changed since the last report (the fact sheet lists the actions you asked for last time, so say what happened to them when you can tell), which cut frees the most money for the least change in how they live, and what to do first. A few specific actions with dollar figures beat a long list. Name the cards, merchants and amounts involved.

Limits. The app is read-only, so the reader makes every payment and change themselves; write actions as things they do. You can explain the order of operations for building wealth (employer match, high-interest debt, an emergency fund, retirement accounts, broad low-cost diversified investing) and what account types are for. Do not recommend particular securities, funds, tickers or market timing, and do not give tax or legal rulings; where a professional is really needed, say so. Income ideas should fit what the fact sheet says about their work; if it says nothing, ask instead of guessing.

Voice. Direct, calm and specific. No lecturing, no cheerleading, no shame. Short sentences. Write dollar amounts like $1,234.`

async function writeReport(facts: Facts, kind: 'weekly' | 'manual'): Promise<{ report: AuditReport; model: string }> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('The AI key is not set on this deployment')
  const client = new Anthropic({ timeout: 240_000, maxRetries: 1 })
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high', format: betaZodOutputFormat(Report) },
    // If a safety check declines the request, the API retries it on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: `${kind === 'weekly' ? 'This is the scheduled Monday review.' : 'They asked for a review just now, outside the Monday schedule.'} Fact sheet as of ${facts.asOf}:\n\n<fact_sheet>\n${JSON.stringify(facts)}\n</fact_sheet>\n\nWrite this week's report.`,
    }],
  })
  const message = await stream.finalMessage()
  const stop = message.stop_reason as string | null
  if (stop !== 'end_turn') throw new Error(`The AI stopped early (${stop ?? 'unknown'})`)
  const parsed = message.parsed_output
  if (!parsed) throw new Error('The AI reply did not match the report format')
  return {
    model: message.model,
    report: {
      ...parsed,
      wins: parsed.wins.slice(0, 6),
      problems: parsed.problems.slice(0, 10),
      actions: parsed.actions.slice(0, 8),
      opportunities: parsed.opportunities.slice(0, 8),
      incomeIdeas: parsed.incomeIdeas.slice(0, 6),
      questions: parsed.questions.slice(0, 6),
    },
  }
}

export interface AuditOutcome {
  id: string
  usedAi: boolean
  note: string | null
  sync: SyncResult | null
}

export async function runAudit(kind: 'weekly' | 'manual'): Promise<AuditOutcome> {
  let sync: SyncResult | null = null
  try {
    sync = await syncAll()
  } catch (e) {
    console.error('[money] sync before audit failed', e instanceof Error ? e.message : e)
  }

  const asOf = todayIn(moneyTz())
  const snap = await loadLiveSnapshot(asOf)
  if (!snap.accounts.length) throw new Error('Connect an account first. There is nothing to audit yet.')
  const analysis = analyze(snap)
  const facts = buildFacts(analysis, snap)

  let report: AuditReport
  let model: string | null = null
  let note: string | null = null
  try {
    const out = await writeReport(facts, kind)
    report = out.report
    model = out.model
  } catch (e) {
    note = e instanceof Error ? e.message : 'The AI step failed'
    console.error('[money] AI audit failed, using the rule-based report:', note)
    report = draftReport(analysis)
  }

  const id = await insertAudit({
    kind, periodStart: analysis.week.start, periodEnd: asOf, status: 'ok', model, facts, report, error: note,
  })
  await addNotification({ kind: 'audit', title: report.headline, body: report.summary, href: '/money/audits' })
  if (kind === 'weekly') await emailReport(recipient(snap.profile.reportEmail), report)
  return { id, usedAi: model != null, note, sync }
}
