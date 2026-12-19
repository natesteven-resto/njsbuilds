import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { addDays, daysBetween, ymd } from './dates'
import { EMPTY_DB, EMPTY_LOG, type DB, type DayLog, type Journal, type Reminders, type Rule, type Run, round } from './model'

/** Everything lives on the phone in one JSON document. Small: 90 days of logs is a few KB. */
const KEY = 'ninety-days/db/v1'
let db: DB = EMPTY_DB
const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | undefined

export async function loadDB() {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (raw) db = { ...EMPTY_DB, ...JSON.parse(raw) }
  } catch (e) {
    console.warn('Could not read saved data', e)
  }
  listeners.forEach((l) => l())
}

function set(next: DB) {
  db = next
  listeners.forEach((l) => l())
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void AsyncStorage.setItem(KEY, JSON.stringify(db)) }, 250)
}

export function useDB() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => db)
}
export function activeRun(d: DB): Run | undefined { return d.runs.find((r) => r.id === d.active) }
export function useRun() { return activeRun(useDB()) }
export function useLogs(runId: string | undefined) { return useDB().logs[runId ?? ''] ?? {} }

/** Today's date; moves on at midnight and when the app comes back to the foreground. */
export function useToday() {
  const [today, setToday] = useState(ymd())
  useEffect(() => {
    const tick = () => setToday(ymd())
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') tick() })
    const timer = setInterval(tick, 60000)
    return () => { sub.remove(); clearInterval(timer) }
  }, [])
  return today
}

export function startRun(run: Run) {
  set({ ...db, runs: [...db.runs, run], active: run.id, logs: { ...db.logs, [run.id]: {} } })
}

export function updateRun(runId: string, patch: Partial<Pick<Run, 'name' | 'goals' | 'rules'>>) {
  set({ ...db, runs: db.runs.map((r) => (r.id === runId ? { ...r, ...patch } : r)) })
}
export function updateRule(runId: string, rule: Rule) {
  const run = db.runs.find((r) => r.id === runId)
  if (run) updateRun(runId, { rules: run.rules.map((r) => (r.id === rule.id ? rule : r)) })
}
export function setReminders(reminders: Reminders) { set({ ...db, reminders }) }

function patchLog(runId: string, date: string, fn: (log: DayLog) => DayLog) {
  const runLogs = db.logs[runId] ?? {}
  const log = runLogs[date] ?? EMPTY_LOG
  set({ ...db, logs: { ...db.logs, [runId]: { ...runLogs, [date]: fn(log) } } })
}

export function toggleCheck(runId: string, date: string, ruleId: string) {
  patchLog(runId, date, (l) => ({ ...l, checks: { ...l.checks, [ruleId]: !l.checks[ruleId] } }))
}
export function addCount(runId: string, date: string, ruleId: string, delta: number) {
  patchLog(runId, date, (l) => ({ ...l, counts: { ...l.counts, [ruleId]: Math.max(0, round((l.counts[ruleId] ?? 0) + delta)) } }))
}
export function setCount(runId: string, date: string, ruleId: string, value: number) {
  patchLog(runId, date, (l) => ({ ...l, counts: { ...l.counts, [ruleId]: Math.max(0, round(value)) } }))
}
export function setJournal(runId: string, date: string, key: keyof Journal, text: string) {
  patchLog(runId, date, (l) => ({ ...l, journal: { goal: '', grateful: '', done: '', ...l.journal, [key]: text } }))
}

/** Development only: fill past days with believable data so the grid has something to show. */
export function fillSample(run: Run, today: string) {
  const logs: Record<string, DayLog> = { ...(db.logs[run.id] ?? {}) }
  const n = Math.min(run.days, daysBetween(run.start, today))
  for (let i = 0; i < n; i++) {
    const date = addDays(run.start, i)
    const good = Math.random() < 0.78
    const log: DayLog = { checks: {}, counts: {} }
    for (const r of run.rules) {
      const hit = good || Math.random() < 0.5
      if (r.kind === 'check') log.checks[r.id] = hit
      if (r.kind === 'count') log.counts[r.id] = hit ? r.target ?? 1 : round((r.target ?? 1) * 0.6)
      if (r.kind === 'journal' && hit) log.journal = { goal: 'Stay consistent', grateful: 'A quiet morning', done: 'Kept every rule' }
    }
    if (i % 9 === 4) { log.checks = {}; log.counts = {}; delete log.journal }
    logs[date] = log
  }
  set({ ...db, logs: { ...db.logs, [run.id]: logs } })
}
