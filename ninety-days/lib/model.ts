import type { SFSymbolName } from './symbols'
import { addDays, daysBetween } from './dates'

export const RUN_DAYS = 90

/** check: done or not. count: a number that reaches a daily target. journal: done when all three prompts are answered. */
export type RuleKind = 'check' | 'count' | 'journal'
export type Rule = {
  id: string
  title: string
  kind: RuleKind
  icon: SFSymbolName
  target?: number
  unit?: string
  /** Amounts for the quick-add buttons, smallest first; the first is also the – step. */
  quick?: number[]
}
export type Run = { id: string; name: string; start: string; days: number; goals: string[]; rules: Rule[]; createdAt: number }
export type Journal = { goal: string; grateful: string; done: string }
export type DayLog = { checks: Record<string, boolean>; counts: Record<string, number>; journal?: Journal }
/** Times are minutes after midnight. */
export type Reminders = { on: boolean; morning: number; evening: number }
export type DB = { version: 1; runs: Run[]; active?: string; logs: Record<string, Record<string, DayLog>>; reminders?: Reminders }
export const DEFAULT_REMINDERS: Reminders = { on: false, morning: 7 * 60 + 30, evening: 20 * 60 + 30 }

export const EMPTY_DB: DB = { version: 1, runs: [], logs: {} }
export const EMPTY_LOG: DayLog = { checks: {}, counts: {} }

export const JOURNAL_PROMPTS: { key: keyof Journal; label: string; hint: string }[] = [
  { key: 'goal', label: 'A goal I’m working toward', hint: 'Run a half marathon by June' },
  { key: 'grateful', label: 'One thing I’m grateful for', hint: 'Dinner with the kids' },
  { key: 'done', label: 'What I got done today', hint: 'Finished the deck, 5 km run' },
]

/** Starter rules, all optional and editable. `on` marks the ones picked by default. */
export const STARTER: (Omit<Rule, 'id'> & { on: boolean })[] = [
  { title: 'Drink water', kind: 'count', icon: 'drop.fill', target: 3, unit: 'L', quick: [0.25, 0.5], on: true },
  { title: 'Sleep', kind: 'count', icon: 'bed.double.fill', target: 7, unit: 'hours', quick: [0.5, 1], on: true },
  { title: 'Walk', kind: 'count', icon: 'figure.walk', target: 10000, unit: 'steps', quick: [1000, 2500], on: true },
  { title: 'Push-ups', kind: 'count', icon: 'figure.strengthtraining.traditional', target: 100, unit: 'reps', quick: [10, 25], on: true },
  { title: 'Cold shower', kind: 'check', icon: 'snowflake', on: true },
  { title: 'No alcohol', kind: 'check', icon: 'nosign', on: true },
  { title: 'Protein with breakfast', kind: 'check', icon: 'fork.knife', on: true },
  { title: 'Daily journal', kind: 'journal', icon: 'pencil.line', on: true },
  { title: 'Read', kind: 'count', icon: 'book.fill', target: 10, unit: 'pages', quick: [5, 10], on: false },
  { title: 'Work out', kind: 'count', icon: 'figure.run', target: 45, unit: 'minutes', quick: [15, 30], on: false },
  { title: 'Meditate', kind: 'count', icon: 'brain.head.profile', target: 10, unit: 'minutes', quick: [5, 10], on: false },
  { title: 'No junk food', kind: 'check', icon: 'leaf.fill', on: false },
  { title: 'No phone in bed', kind: 'check', icon: 'iphone.slash', on: false },
]

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const round = (n: number) => Math.round(n * 100) / 100
export function fmt(n: number) {
  if (n >= 1000) return n.toLocaleString()
  return String(round(n))
}

export function ruleDone(rule: Rule, log: DayLog | undefined): boolean {
  if (!log) return false
  if (rule.kind === 'check') return !!log.checks[rule.id]
  if (rule.kind === 'count') return (log.counts[rule.id] ?? 0) >= (rule.target ?? 1)
  const j = log.journal
  return !!j && JOURNAL_PROMPTS.every((p) => j[p.key].trim().length > 0)
}

/** How much of a rule is done, 0–1, for progress bars. */
export function ruleFraction(rule: Rule, log: DayLog | undefined): number {
  if (!log) return 0
  if (rule.kind === 'count') return Math.min(1, (log.counts[rule.id] ?? 0) / (rule.target ?? 1))
  if (rule.kind === 'journal') return log.journal ? JOURNAL_PROMPTS.filter((p) => log.journal![p.key].trim()).length / 3 : 0
  return ruleDone(rule, log) ? 1 : 0
}

export function dayCount(run: Run, log: DayLog | undefined) {
  const done = run.rules.filter((r) => ruleDone(r, log)).length
  return { done, total: run.rules.length }
}

export type DayStatus = 'complete' | 'partial' | 'missed' | 'open' | 'future'

/** complete: every rule done. Today stays 'open' until it is complete; earlier days are partial or missed. */
export function dayStatus(run: Run, log: DayLog | undefined, date: string, today: string): DayStatus {
  if (date > today) return 'future'
  const { done, total } = dayCount(run, log)
  if (total > 0 && done === total) return 'complete'
  if (date === today) return 'open'
  return done > 0 ? 'partial' : 'missed'
}

/** Day 1 is the start date. Can be ≤ 0 before the run starts or > days after it ends. */
export function dayNumber(run: Run, date: string) { return daysBetween(run.start, date) + 1 }
export function dateOf(run: Run, day: number) { return addDays(run.start, day - 1) }
export function lastDate(run: Run) { return dateOf(run, run.days) }

export function streaks(run: Run, logs: Record<string, DayLog>, today: string) {
  const last = Math.min(run.days, dayNumber(run, today))
  let best = 0, streak = 0, complete = 0, counted = 0
  for (let day = 1; day <= last; day++) {
    const date = dateOf(run, day)
    const s = dayStatus(run, logs[date], date, today)
    // An unfinished today doesn't break the streak or count against you yet.
    if (s === 'open') continue
    counted++
    if (s === 'complete') { streak++; complete++; best = Math.max(best, streak) }
    else streak = 0
  }
  return { current: streak, best, complete, counted }
}
