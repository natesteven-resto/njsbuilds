// Tiny localStorage-backed progress tracker. Every practice mode records answers here
// so the "Weak Spots" review and chapter mastery bars work across sessions.

export type QStat = { seen: number; correct: number; last: boolean; at: number }
type Store = Record<string, QStat>

const KEY = 'ava-progress-v1'
const EVENT = 'ava-progress'

function read(): Store {
  if (typeof window === 'undefined') return {}
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as Store
  } catch {
    return {}
  }
}

export function recordAnswer(id: string, ok: boolean) {
  if (typeof window === 'undefined') return
  const s = read()
  const prev = s[id] ?? { seen: 0, correct: 0, last: false, at: 0 }
  s[id] = { seen: prev.seen + 1, correct: prev.correct + (ok ? 1 : 0), last: ok, at: Date.now() }
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
    window.dispatchEvent(new Event(EVENT))
  } catch {}
}

export function getStats(): Store {
  return read()
}

// Stable snapshot for useSyncExternalStore (same object until storage changes).
let cacheRaw: string | null = null
let cacheVal: Store = {}
const EMPTY: Store = {}
export function getStatsSnapshot(): Store {
  const raw = localStorage.getItem(KEY) || '{}'
  if (raw !== cacheRaw) {
    cacheRaw = raw
    try { cacheVal = JSON.parse(raw) as Store } catch { cacheVal = {} }
  }
  return cacheVal
}
export function getStatsServerSnapshot(): Store {
  return EMPTY
}

/** Ids whose most recent attempt was wrong. */
export function missedIds(): Set<string> {
  const s = read()
  return new Set(Object.keys(s).filter((k) => !s[k].last))
}

/** Mastery for a set of question ids: share of ids whose last attempt was correct. */
export function mastery(ids: string[]): { seen: number; mastered: number; total: number } {
  const s = read()
  let seen = 0
  let mastered = 0
  for (const id of ids) {
    if (s[id]) {
      seen++
      if (s[id].last) mastered++
    }
  }
  return { seen, mastered, total: ids.length }
}

export function resetProgress() {
  if (typeof window === 'undefined') return
  localStorage.removeItem(KEY)
  window.dispatchEvent(new Event(EVENT))
}

export function onProgressChange(cb: () => void) {
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

// Simple best-score store for games.
export function getBest(game: string): number {
  if (typeof window === 'undefined') return 0
  return Number(localStorage.getItem(`ava-best-${game}`) || 0)
}
export function setBest(game: string, score: number) {
  if (typeof window === 'undefined') return
  if (score > getBest(game)) localStorage.setItem(`ava-best-${game}`, String(score))
}
