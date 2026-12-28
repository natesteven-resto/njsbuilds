/**
 * Money — small presentational pieces shared by every page.
 * No hooks here, so these render on the server.
 */

import Link from 'next/link'

import { usd } from '@/lib/money/util'

export function PageHead({ eyebrow, title, children, right }: {
  eyebrow?: string
  title: string
  children?: React.ReactNode
  right?: React.ReactNode
}) {
  return (
    <header style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 20 }}>
      <div style={{ maxWidth: 720 }}>
        {eyebrow && <div className="eyebrow" style={{ marginBottom: 6 }}>{eyebrow}</div>}
        <h1 className="h1">{title}</h1>
        {children && <p className="sub" style={{ marginTop: 8 }}>{children}</p>}
      </div>
      {right && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{right}</div>}
    </header>
  )
}

export function Card({ title, hint, right, children, flush, style }: {
  title?: string
  hint?: React.ReactNode
  right?: React.ReactNode
  children: React.ReactNode
  flush?: boolean
  style?: React.CSSProperties
}) {
  const head = (title || right) && (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: flush ? 0 : 14, padding: flush ? '18px 20px 12px' : 0 }}>
      <div>
        {title && <h2 className="h2">{title}</h2>}
        {hint && <p className="sub small" style={{ marginTop: 3 }}>{hint}</p>}
      </div>
      {right}
    </div>
  )
  return <section className={`card${flush ? ' flush' : ''}`} style={style}>{head}{children}</section>
}

export function Stat({ label, value, note, tone, children }: {
  label: string
  value: string
  note?: React.ReactNode
  tone?: 'good' | 'bad' | 'warn'
  children?: React.ReactNode
}) {
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="small sub">{label}</div>
      <div className="stat" style={{ marginTop: 4 }}>{value}</div>
      {note && <div className={`small ${tone ?? 'dim'}`} style={{ marginTop: 4 }}>{note}</div>}
      {children}
    </div>
  )
}

/** Up/down change with an arrow, so direction never depends on color alone. */
export function Delta({ value, goodWhenDown, suffix }: { value: number; goodWhenDown?: boolean; suffix?: string }) {
  if (Math.abs(value) < 0.5) return <span className="dim">No change{suffix ? ` ${suffix}` : ''}</span>
  const down = value < 0
  const good = goodWhenDown ? down : !down
  return <span className={good ? 'good' : 'bad'}>{down ? '▼' : '▲'} {usd(Math.abs(value))}{suffix ? ` ${suffix}` : ''}</span>
}

export function Meter({ value, color, label }: { value: number; color?: string; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className="track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <i style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

/** A ranked list of horizontal bars: name on the left, one number at the tip. */
export function Bars({ rows, color = 'var(--s1)', format = usd }: {
  rows: { label: string; value: number; sub?: string; href?: string }[]
  color?: string
  format?: (n: number) => string
}) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 11 }}>
      {rows.map((r) => {
        const body = (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 5 }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}{r.sub ? <span className="dim"> · {r.sub}</span> : null}</span>
              <span className="tnum" style={{ fontWeight: 600 }}>{format(r.value)}</span>
            </div>
            <div className="track"><i style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, background: color }} /></div>
          </>
        )
        return r.href ? <Link key={r.label} href={r.href} style={{ display: 'block', minWidth: 0 }}>{body}</Link> : <div key={r.label} style={{ minWidth: 0 }}>{body}</div>
      })}
    </div>
  )
}

/** One whole split into parts. Blocks wide enough print their share; the legend carries the names and amounts. */
export function SegBar({ parts, label }: { parts: { name: string; value: number; color: string }[]; label: string }) {
  const shown = parts.filter((p) => p.value > 0.5)
  const total = shown.reduce((a, p) => a + p.value, 0) || 1
  return (
    <div>
      <div role="img" aria-label={`${label}: ${shown.map((p) => `${p.name} ${usd(p.value)} (${Math.round((p.value / total) * 100)}%)`).join(', ')}`} style={{ display: 'flex', gap: 2, height: 28 }}>
        {shown.map((p) => {
          const share = p.value / total
          return (
            <div key={p.name} title={`${p.name}: ${usd(p.value)} (${Math.round(share * 100)}%)`} style={{ flex: `${p.value} 0 0`, minWidth: 3, background: p.color, borderRadius: 4, display: 'flex', alignItems: 'center', paddingLeft: 7, fontSize: 12, fontWeight: 700, color: '#fff', overflow: 'visible' }}>
              {share >= 0.09 ? `${Math.round(share * 100)}%` : ''}
            </div>
          )
        })}
      </div>
      <div className="legend" style={{ marginTop: 12 }}>
        {shown.map((p) => (
          <span key={p.name}><i style={{ background: p.color }} /><span style={{ color: 'var(--m-ink)' }}>{p.name}</span> <span className="tnum">{usd(p.value)}</span></span>
        ))}
      </div>
    </div>
  )
}

/** A small trend line for a stat tile. No axes: the tile's number is the value. */
export function Spark({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null
  const min = Math.min(...values), max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(26 - ((v - min) / span) * 22).toFixed(2)}`)
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label={label} style={{ width: '100%', height: 30, marginTop: 8, display: 'block' }}>
      <polyline points={pts.join(' ')} fill="none" stroke="var(--m-ink3)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function Empty({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '44px 24px' }}>
      <h2 className="h2">{title}</h2>
      <p className="sub" style={{ maxWidth: 460, margin: '8px auto 0' }}>{children}</p>
      {action && <div style={{ marginTop: 18 }}>{action}</div>}
    </div>
  )
}

/** Shown on every page until a first account is connected. */
export function NothingYet() {
  return (
    <Empty title="Nothing to analyze yet" action={<Link className="btn primary" href="/money/accounts">Connect an account</Link>}>
      Connect a bank or card and this page fills in on its own. Most banks send about two years of history in the first few minutes.
    </Empty>
  )
}

export const Footnote = ({ children }: { children: React.ReactNode }) => (
  <p className="small dim" style={{ marginTop: 22, maxWidth: 760 }}>{children}</p>
)
