/** Days are stored as local calendar dates, 'YYYY-MM-DD', so time zones and DST never shift them. */
const pad = (n: number) => String(n).padStart(2, '0')
const utc = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) }

export function ymd(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export function addDays(s: string, n: number) {
  const t = new Date(utc(s) + n * 86400000)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
export function daysBetween(a: string, b: string) { return Math.round((utc(b) - utc(a)) / 86400000) }
export function pretty(s: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts)
}
