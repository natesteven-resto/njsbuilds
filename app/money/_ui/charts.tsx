'use client'

/**
 * Money — the two interactive charts (lines over time, grouped columns).
 * Drawn at the container's real pixel width so text never scales, with a
 * crosshair / tooltip on hover or touch and a "show the numbers" table.
 */

import { useEffect, useRef, useState } from 'react'

import { usd, usdShort } from '@/lib/money/util'

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 8 ? 8 : 10
  return m * p
}

export interface LineSeries {
  name: string
  color: string
  /** One value per x step. A shorter list means the line ends there. */
  values: number[]
  dashed?: boolean
  /** Shown beside the name in the legend, e.g. the end date. */
  note?: string
}

export function LineChart({ series, labels, height = 260, steps }: {
  series: LineSeries[]
  /** Label for each x step (e.g. "May 2028"). */
  labels: string[]
  height?: number
  /** How many x steps to draw; lines longer than this run off the right edge. */
  steps?: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const n = Math.max(2, steps ?? Math.max(...series.map((s) => s.values.length)))
  const pad = { l: 46, r: 14, t: 12, b: 28 }
  const w = Math.max(width, 240)
  const iw = w - pad.l - pad.r
  const ih = height - pad.t - pad.b
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values.slice(0, n))))
  const x = (i: number) => pad.l + (i / (n - 1)) * iw
  const y = (v: number) => pad.t + ih - (v / max) * ih
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  const xEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 86))))
  const xTicks = Array.from({ length: n }, (_, i) => i).filter((i) => i % xEvery === 0 && i < labels.length)

  const move = (clientX: number, target: Element) => {
    const box = target.getBoundingClientRect()
    const i = Math.round(((clientX - box.left - pad.l) / iw) * (n - 1))
    setHover(Math.min(n - 1, Math.max(0, i)))
  }

  return (
    <div>
      <div className="legend" style={{ marginBottom: 10 }}>
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            <span style={{ color: 'var(--m-ink)' }}>{s.name}</span>
            {s.note ? <span className="dim"> · {s.note}</span> : null}
          </span>
        ))}
      </div>
      <div ref={ref} style={{ position: 'relative', height }}>
        {width > 0 && (
          <svg
            width={w} height={height} role="img"
            aria-label={`Line chart: ${series.map((s) => `${s.name}${s.note ? `, ${s.note}` : ''}`).join('; ')}`}
            onPointerMove={(e) => move(e.clientX, e.currentTarget)}
            onPointerDown={(e) => move(e.clientX, e.currentTarget)}
            onPointerLeave={() => setHover(null)}
            style={{ display: 'block', touchAction: 'pan-y' }}
          >
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--m-axis)' : 'var(--m-grid)'} strokeWidth={1} />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--m-ink3)" style={{ fontVariantNumeric: 'tabular-nums' }}>{usdShort(t)}</text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text key={i} x={x(i)} y={height - 8} textAnchor={i === 0 ? 'start' : 'middle'} fontSize={11} fill="var(--m-ink3)">{labels[i]}</text>
            ))}
            {series.map((s, si) => {
              const pts = s.values.slice(0, n)
              if (pts.length < 2) return null
              const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
              const endsInView = s.values.length <= n
              const last = pts.length - 1
              return (
                <g key={s.name}>
                  {si === 0 && <path d={`${d}L${x(last).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z`} fill={s.color} opacity={0.1} />}
                  <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? '6 4' : undefined} />
                  {endsInView && <circle cx={x(last)} cy={y(pts[last])} r={4.5} fill={s.color} stroke="var(--m-card)" strokeWidth={2} />}
                </g>
              )
            })}
            {hover != null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--m-ink3)" strokeWidth={1} />
                {series.map((s) => s.values[hover] != null && (
                  <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r={4.5} fill={s.color} stroke="var(--m-card)" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        )}
        {hover != null && width > 0 && (
          <div className="tip" style={{ top: 6, left: Math.min(Math.max(x(hover) + 12, 0), w - 190) }}>
            <div className="dim" style={{ marginBottom: 4 }}>{labels[hover] ?? ''}</div>
            {series.map((s) => (
              <div key={s.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 14 }}>
                <span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: s.color, marginRight: 6 }} />{s.name}</span>
                <span className="tnum" style={{ fontWeight: 600 }}>{s.values[hover] != null ? usd(s.values[hover]) : 'Paid off'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="nums">
        <summary>Show the numbers</summary>
        <div className="scroll-x" style={{ marginTop: 8 }}>
          <table className="tbl">
            <thead><tr><th>Month</th>{series.map((s) => <th key={s.name} className="num">{s.name}</th>)}</tr></thead>
            <tbody>
              {Array.from({ length: n }, (_, i) => i).filter((i) => i % Math.max(1, Math.ceil(n / 24)) === 0).map((i) => (
                <tr key={i}>
                  <td>{labels[i] ?? ''}</td>
                  {series.map((s) => <td key={s.name} className="num">{s.values[i] != null ? usd(s.values[i]) : 'Paid off'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

export function Columns({ groups, series, height = 220 }: {
  groups: { label: string; values: number[]; note?: string }[]
  series: { name: string; color: string }[]
  height?: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 46, r: 8, t: 12, b: 28 }
  const w = Math.max(width, 240)
  const iw = w - pad.l - pad.r
  const ih = height - pad.t - pad.b
  const max = niceMax(Math.max(1, ...groups.flatMap((g) => g.values)))
  const band = iw / Math.max(groups.length, 1)
  const gap = 2
  const bar = Math.max(4, Math.min(24, (band * 0.62 - gap * (series.length - 1)) / series.length))
  const groupW = bar * series.length + gap * (series.length - 1)
  const y = (v: number) => pad.t + ih - (Math.max(0, v) / max) * ih
  const yTicks = [0, 0.5, 1].map((f) => f * max)

  return (
    <div>
      <div className="legend" style={{ marginBottom: 10 }}>
        {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}
      </div>
      <div ref={ref} style={{ position: 'relative', height }}>
        {width > 0 && (
          <svg width={w} height={height} role="img" aria-label={`Column chart of ${series.map((s) => s.name).join(' and ')} by month`} onPointerLeave={() => setHover(null)} style={{ display: 'block' }}>
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--m-axis)' : 'var(--m-grid)'} strokeWidth={1} />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--m-ink3)">{usdShort(t)}</text>
              </g>
            ))}
            {groups.map((g, gi) => {
              const x0 = pad.l + gi * band + (band - groupW) / 2
              return (
                <g key={g.label} onPointerEnter={() => setHover(gi)} onPointerDown={() => setHover(gi)}>
                  <rect x={pad.l + gi * band} y={pad.t} width={band} height={ih} fill={hover === gi ? 'rgba(255,255,255,0.04)' : 'transparent'} />
                  {g.values.map((v, si) => {
                    const top = y(v)
                    const h = pad.t + ih - top
                    const bx = x0 + si * (bar + gap)
                    const r = Math.min(4, h, bar / 2)
                    return h > 0.5 ? (
                      <path key={si} d={`M${bx},${top + h}V${top + r}Q${bx},${top} ${bx + r},${top}H${bx + bar - r}Q${bx + bar},${top} ${bx + bar},${top + r}V${top + h}Z`} fill={series[si].color} />
                    ) : null
                  })}
                  <text x={pad.l + gi * band + band / 2} y={height - 8} textAnchor="middle" fontSize={11} fill="var(--m-ink3)">{g.label}</text>
                </g>
              )
            })}
          </svg>
        )}
        {hover != null && width > 0 && groups[hover] && (
          <div className="tip" style={{ top: 6, left: Math.min(Math.max(pad.l + hover * band + band / 2 + 14, 0), w - 190) }}>
            <div className="dim" style={{ marginBottom: 4 }}>{groups[hover].label}{groups[hover].note ? ` · ${groups[hover].note}` : ''}</div>
            {series.map((s, si) => (
              <div key={s.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 14 }}>
                <span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: s.color, marginRight: 6 }} />{s.name}</span>
                <span className="tnum" style={{ fontWeight: 600 }}>{usd(groups[hover].values[si])}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="nums">
        <summary>Show the numbers</summary>
        <div className="scroll-x" style={{ marginTop: 8 }}>
          <table className="tbl">
            <thead><tr><th>Month</th>{series.map((s) => <th key={s.name} className="num">{s.name}</th>)}</tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.label}><td>{g.label}{g.note ? ` (${g.note})` : ''}</td>{g.values.map((v, i) => <td key={i} className="num">{usd(v)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
