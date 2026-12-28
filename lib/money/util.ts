/** Money — small pure helpers: dates, rounding, formatting, merchant keys. */

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export function sum(xs: number[]): number {
  let t = 0
  for (const x of xs) t += x
  return t
}

export function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// ── Dates (all 'YYYY-MM-DD', treated as calendar days in UTC to avoid DST drift) ──

export function toDate(d: string): Date {
  return new Date(d + 'T00:00:00Z')
}
export function fromDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}
export function addDays(d: string, n: number): string {
  const x = toDate(d)
  x.setUTCDate(x.getUTCDate() + n)
  return fromDate(x)
}
export function addMonths(d: string, n: number): string {
  const x = toDate(d)
  const day = x.getUTCDate()
  x.setUTCDate(1)
  x.setUTCMonth(x.getUTCMonth() + n)
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()
  x.setUTCDate(Math.min(day, last))
  return fromDate(x)
}
export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000)
}
export const monthKey = (d: string) => d.slice(0, 7)
export const monthStart = (d: string) => d.slice(0, 7) + '-01'

/** Today's calendar date in a time zone (defaults to US Central, where the owner lives). */
export function todayIn(tz = 'America/Chicago', now: Date = new Date()): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  return p // en-CA formats as YYYY-MM-DD
}

// ── Formatting ──

export function usd(n: number, opts: { cents?: boolean; sign?: boolean } = {}): string {
  const abs = Math.abs(n)
  const s = abs.toLocaleString('en-US', {
    minimumFractionDigits: opts.cents ? 2 : 0,
    maximumFractionDigits: opts.cents ? 2 : 0,
  })
  const neg = n < 0 ? '−' : opts.sign && n > 0 ? '+' : ''
  return `${neg}$${s}`
}

/** $12.4k style for tight spaces. */
export function usdShort(n: number): string {
  const abs = Math.abs(n)
  const neg = n < 0 ? '−' : ''
  if (abs >= 1_000_000) return `${neg}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`
  if (abs >= 10_000) return `${neg}$${Math.round(abs / 1000)}k`
  if (abs >= 1_000) return `${neg}$${(abs / 1000).toFixed(1)}k`
  return `${neg}$${Math.round(abs)}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function fmtMonth(d: string): string {
  return `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`
}
export function fmtDay(d: string): string {
  return `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`
}
export function fmtDuration(months: number): string {
  if (months <= 0) return 'now'
  const y = Math.floor(months / 12)
  const m = months % 12
  if (!y) return `${m} mo`
  if (!m) return `${y} yr`
  return `${y} yr ${m} mo`
}

// ── Merchants ──

const NOISE = /\b(pos|debit|credit|purchase|card|checkcard|recurring|payment|pmt|ach|web|online|pending|visa|mc|inc|llc|co|corp|usa|www|com|net|sq|tst|pp|paypal|autopay|bill)\b/g

/**
 * A stable key for "the same merchant" across messy bank descriptions:
 * "SQ *MIDWEST COFFEE #1234 WICHITA KS" and "Midwest Coffee" both → "midwest coffee".
 */
export function merchantKey(raw: string): string {
  let s = (raw || '').toLowerCase()
  s = s.replace(/[*#]/g, ' ').replace(/\.(com|net|org)\b/g, ' ').replace(/[^a-z0-9& ]+/g, ' ')
  s = s.replace(/\b\d{3,}\b/g, ' ') // store numbers, phone fragments, reference ids
  s = s.replace(NOISE, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  const words = s.split(' ').filter(Boolean).slice(0, 3)
  return words.join(' ') || (raw || '').toLowerCase().trim() || 'unknown'
}

export function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase())
}
