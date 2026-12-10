'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Building2, Check, CircleHelp, FileText, Info, Plus, Sparkles, Undo2 } from 'lucide-react'
import { EmptyState } from '../../../_components/EmptyState'
import { PropertyForm } from '../../../_components/PropertyForm'
import { useUI } from '../../../_components/ui'
import { CATEGORIES, categoryById } from '../../../_lib/categories'
import { fmtDate, today } from '../../../_lib/dates'
import { saveFile } from '../../../_lib/files'
import { takeHandOff } from '../../../_lib/handoff'
import { fmtMoney } from '../../../_lib/money'
import { checkTotals, prepareFile, readReport, reportProperties, toReview, toTransactions, type ReviewLine } from '../../../_lib/pmreport'
import { REPORT_CATEGORIES, type ReportResult } from '../../../_lib/pmreport-schema'
import { isManaged } from '../../../_lib/reports'
import { addTransactions, getDB, removeTransactions, updateProperty, useDB, useHydrated } from '../../../_lib/store'
import type { DB, Property } from '../../../_lib/types'

type Stage =
  | { at: 'pick' }
  | { at: 'reading'; fileName: string; started: number }
  | { at: 'review'; file: File; result: ReportResult; lines: ReviewLine[] }
  | { at: 'done'; ids: string[]; count: number; manager: string; propertyIds: string[] }

const PICKABLE = CATEGORIES.filter((c) => (REPORT_CATEGORIES as readonly string[]).includes(c.id))

export default function ManagerReportPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { toast } = useUI()
  const fileRef = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<Stage>({ at: 'pick' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)

  const properties = useMemo(() => db.properties.filter((p) => !p.archived), [db.properties])
  // A file dropped on the Import page that wasn't a bank CSV.
  const onFileRef = useRef<((f: File) => Promise<void>) | null>(null)
  useEffect(() => {
    if (!hydrated) return
    const f = takeHandOff()
    if (f) void onFileRef.current?.(f)
  }, [hydrated])
  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (properties.length === 0) return <EmptyState />

  const onFile = async (file: File) => {
    setError('')
    const prepared = await prepareFile(file)
    if ('error' in prepared) { setError(prepared.error); return }
    setStage({ at: 'reading', fileName: file.name, started: Date.now() })
    const res = await readReport(prepared, reportProperties(db), today())
    if ('error' in res) { setError(res.error); setStage({ at: 'pick' }); return }
    if (!res.result.lines.length) { setError('PropMan couldn’t find any transactions in ' + file.name + '. Is it the owner statement?'); setStage({ at: 'pick' }); return }
    setStage({ at: 'review', file, result: res.result, lines: toReview(res.result, db) })
  }
  onFileRef.current = onFile

  // ── Done ──
  if (stage.at === 'done') {
    // Properties on this report not yet marked as run by a manager: offer to mark them, so Today stops
    // asking for tenants and rent there. Only when the report named the company.
    const named = stage.manager !== 'property manager'
    const unmarked = named ? properties.filter((p) => stage.propertyIds.includes(p.id) && !isManaged(p)) : []
    const markAll = () => {
      for (const p of unmarked) updateProperty(p.id, { managedBy: stage.manager })
      toast(unmarked.length === 1 ? unmarked[0].name + ' is marked as managed by ' + stage.manager : unmarked.length + ' properties marked as managed by ' + stage.manager)
    }
    return (
      <div className="db-page" style={{ gap: 14, maxWidth: 640 }}>
        <div className="db-card db-card-pad" style={{ textAlign: 'center', display: 'grid', gap: 10, justifyItems: 'center', padding: '32px 20px' }}>
          <span className="db-avatar" style={{ background: 'var(--db-income)', width: 48, height: 48 }}><Check /></span>
          <h1 className="db-h1 db-display" style={{ margin: 0 }}>Added {stage.count} transaction{stage.count === 1 ? '' : 's'}</h1>
          <p className="db-sub" style={{ margin: 0 }}>They’re in your books under “Managed by {stage.manager}”, with the report attached to each one.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
            <Link className="db-btn db-btn-primary" href="/propman/transactions">See transactions</Link>
            <button type="button" className="db-btn" onClick={() => setStage({ at: 'pick' })}><FileText /> Read another report</button>
            <button type="button" className="db-btn db-btn-ghost" onClick={() => { removeTransactions(stage.ids); toast('Removed them'); setStage({ at: 'pick' }) }}><Undo2 /> Undo</button>
          </div>
        </div>
        {unmarked.length > 0 && (
          <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <Building2 style={{ width: 18, height: 18, flex: 'none', marginTop: 2, color: 'var(--db-brand2)' }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>Does {stage.manager} run {unmarked.length === 1 ? unmarked[0].name : 'these properties'}?</div>
                <div className="db-sub" style={{ marginTop: 2 }}>
                  {unmarked.length > 1 && <>{unmarked.map((p) => p.name).join(', ')}. </>}
                  If so, PropMan stops asking you to find tenants, chase rent or renew leases there. You can change it on the property any time.
                </div>
              </div>
            </div>
            <button type="button" className="db-btn" style={{ justifySelf: 'start' }} onClick={markAll}><Check /> Yes, mark {unmarked.length === 1 ? 'it' : 'them'} as managed</button>
          </div>
        )}
      </div>
    )
  }

  // ── Reading ──
  if (stage.at === 'reading') return <Reading fileName={stage.fileName} started={stage.started} />

  // ── Pick a file ──
  if (stage.at === 'pick') {
    return (
      <div className="db-page" style={{ gap: 14, maxWidth: 640 }}>
        <div className="db-head">
          <div>
            <Link href="/propman/import" className="db-btn db-btn-ghost db-btn-sm" style={{ marginLeft: -10, marginBottom: 6 }}><ArrowLeft /> Import</Link>
            <h1 className="db-h1 db-display">Property manager reports</h1>
            <div className="db-sub">Drop in your manager’s monthly owner statement. PropMan reads every line, sorts it to the right property and tax category, and shows you before anything is saved.</div>
          </div>
        </div>

        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 14 }}>
          <label className="db-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void onFile(f) }}>
            <Sparkles />
            <b>Choose the report</b>
            <span>PDF, photo, Excel, CSV, Word or email — or drag it here</span>
            <input ref={fileRef} type="file" accept=".pdf,application/pdf,image/*,.xlsx,.xlsm,.xls,.csv,.tsv,.txt,.docx,.eml,.html,.htm" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f) }} />
          </label>
          {error && <div className="db-error" role="alert">{error}</div>}
          <p className="db-faint" style={{ fontSize: 13, margin: 0 }}>The report is sent to Claude (Anthropic’s AI) to be read, then the answer comes straight back here. Nothing is added until you approve it.</p>
        </div>

        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 8 }}>
          <b style={{ display: 'flex', alignItems: 'center', gap: 8 }}><CircleHelp size={17} className="db-brandc" /> How it’s booked</b>
          <ul className="db-steps">
            <li><b>Rent</b> goes in at the full amount collected, and the manager’s cut goes in as <b>Management fees</b>, so both show up on your taxes.</li>
            <li><b>Repairs, utilities, HOA, fees</b> are sorted into the matching Schedule E lines.</li>
            <li><b>What they paid you</b> is recorded but isn’t income; the rent already counted. When that payout lands in your bank, mark it “Payout from property manager” so it isn’t counted twice.</li>
            <li>Bills your manager paid don’t count toward your 1099s. They file those.</li>
          </ul>
        </div>
      </div>
    )
  }

  // ── Review ──
  const { result, lines, file } = stage
  const setLines = (next: ReviewLine[]) => setStage({ ...stage, lines: next })
  const change = (key: string, patch: Partial<ReviewLine>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const checks = checkTotals(result, lines)
  const ready = lines.filter((l) => l.include && l.propertyId && l.cents > 0)
  const needsProperty = lines.filter((l) => l.include && !l.propertyId).length
  const dups = lines.filter((l) => l.duplicateOf).length
  // Properties on the report that aren't in PropMan yet, with the lines waiting on them.
  const unmatched = result.properties
    .map((rp) => ({ rp, count: lines.filter((l) => !l.propertyId && l.propertyLabel === rp.label).length }))
    .filter((x) => x.count > 0)
  /** Point every waiting line for a report property at one of yours, matching units by name. */
  const assign = (label: string, p: Property) => {
    const unitFor = (name: string) => {
      const n = name.trim().toLowerCase().replace(/^(unit|apt|apartment|#)\s*/, '')
      return p.units.find((u) => u.label.trim().toLowerCase().replace(/^(unit|apt|apartment|#)\s*/, '') === n)?.id ?? ''
    }
    setStage({
      ...stage,
      result: { ...result, properties: result.properties.map((rp) => (rp.label === label ? { ...rp, propertyId: p.id } : rp)) },
      lines: lines.map((l) => (!l.propertyId && l.propertyLabel === label ? { ...l, propertyId: p.id, unitId: l.unitLabel ? unitFor(l.unitLabel) : '' } : l)),
    })
  }
  const addingRp = adding !== null ? result.properties.find((rp) => rp.label === adding) : undefined

  const groups = [...properties.map((p) => ({ id: p.id, name: p.name })), { id: '', name: 'Which property?' }]
    .map((g) => ({ ...g, lines: lines.filter((l) => l.propertyId === g.id) }))
    .filter((g) => g.lines.length)

  const commit = async () => {
    setBusy(true)
    const saved = await saveFile(file).catch(() => null)
    const fileId = saved && saved.ok ? saved.id : undefined
    const txs = addTransactions(toTransactions(result, lines, fileId, getDB()))
    setBusy(false)
    setStage({ at: 'done', ids: txs.map((t) => t.id), count: txs.length, manager: result.manager || 'property manager', propertyIds: [...new Set(txs.map((t) => t.propertyId))] })
  }

  return (
    <div className="db-page" style={{ gap: 14 }}>
      <div className="db-head">
        <div>
          <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => setStage({ at: 'pick' })} style={{ marginLeft: -10 }}><ArrowLeft /> Different report</button>
          <h1 className="db-h1 db-display">{result.manager || 'Manager report'}</h1>
          <div className="db-sub db-num">
            {result.periodStart && result.periodEnd ? fmtDate(result.periodStart) + ' – ' + fmtDate(result.periodEnd, { year: true }) + ' · ' : ''}{file.name} &middot; {lines.length} line{lines.length === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
        <h2 className="db-h2">Does it add up?</h2>
        <div style={{ display: 'grid', gap: 6 }}>
          {checks.map((c) => {
            const ok = c.theirs == null || c.theirs === c.ours
            return (
              <div key={c.label} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 14 }}>
                <span style={{ width: 92, flex: 'none' }} className="db-muted">{c.label}</span>
                <b className="db-num">{fmtMoney(c.ours)}</b>
                {c.theirs == null
                  ? <span className="db-faint">(report doesn’t show a total)</span>
                  : ok
                    ? <span className="db-income" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Check size={14} /> matches the report</span>
                    : <span className="db-expense" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><AlertTriangle size={14} /> report says {fmtMoney(c.theirs)} ({fmtMoney(c.ours - c.theirs, { sign: true })})</span>}
              </div>
            )
          })}
        </div>
        <div className="db-help">Totals count every line read, checked or not. If one is off, look for a missing or doubled line below.</div>
      </div>

      {(result.notes.length > 0 || dups > 0) && (
        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 8 }}>
          <b style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Info size={17} className="db-brandc" /> Worth knowing</b>
          <ul className="db-steps" style={{ margin: 0 }}>
            {dups > 0 && <li>{dups} line{dups === 1 ? ' looks' : 's look'} like {dups === 1 ? 'it’s' : 'they’re'} already in your books, so {dups === 1 ? 'it’s' : 'they’re'} unchecked.</li>}
            {result.notes.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
        </div>
      )}

      {unmatched.length > 0 && (
        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 10 }}>
          <div>
            <h2 className="db-h2">New to PropMan</h2>
            <div className="db-sub">The report covers {unmatched.length === 1 ? 'a property' : unmatched.length + ' properties'} you haven’t added yet. Add {unmatched.length === 1 ? 'it' : 'them'} here, or point {unmatched.length === 1 ? 'it' : 'each'} at one of yours if the name just doesn’t match.</div>
          </div>
          <div className="db-list">
            {unmatched.map(({ rp, count }) => (
              <div key={rp.label} className="db-li" style={{ cursor: 'default', flexWrap: 'wrap', gap: 10 }}>
                <Building2 size={18} className="db-faint" style={{ flex: 'none' }} />
                <span className="db-li-main" style={{ minWidth: 160 }}>
                  <span className="db-li-title" style={{ display: 'block' }}>{rp.address || rp.label}</span>
                  <span className="db-li-sub" style={{ display: 'block' }}>
                    {[rp.city, rp.state].filter(Boolean).join(', ')}{rp.city || rp.state ? ' · ' : ''}{count} line{count === 1 ? '' : 's'}{rp.units.length > 1 ? ' · ' + rp.units.length + ' units' : ''}
                  </span>
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="db-btn db-btn-primary db-btn-sm" onClick={() => setAdding(rp.label)}><Plus /> Add this property</button>
                  <select className="db-select" style={{ height: 34, width: 'auto' }} aria-label={'Match ' + rp.label + ' to one of your properties'} value="" onChange={(e) => { const p = properties.find((x) => x.id === e.target.value); if (p) assign(rp.label, p) }}>
                    <option value="">It’s one of mine…</option>
                    {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {groups.map((g) => {
        const inc = g.lines.filter((l) => l.include && l.kind === 'income' && categoryById(l.categoryId).pl).reduce((a, l) => a + l.cents, 0)
        const exp = g.lines.filter((l) => l.include && l.kind === 'expense' && categoryById(l.categoryId).pl).reduce((a, l) => a + l.cents, 0)
        return (
          <div key={g.id || 'none'}>
            <div className="db-card-head" style={{ marginBottom: 6 }}>
              <h2 className="db-h2">{g.id ? g.name : 'Not matched to a property'}</h2>
              {g.id && <span className="db-sub db-num">Profit {fmtMoney(inc - exp, { cents: false })}</span>}
            </div>
            {!g.id && <div className="db-sub" style={{ marginBottom: 6 }}>Pick the property for each of these, or uncheck them.</div>}
            <div className="db-list">
              {g.lines.map((l) => <ReportRow key={l.key} l={l} db={db} onChange={(p) => change(l.key, p)} />)}
            </div>
          </div>
        )
      })}

      {addingRp && (
        <PropertyForm
          prefill={{ name: addingRp.address || addingRp.label, address: addingRp.address, city: addingRp.city, state: addingRp.state, zip: addingRp.zip, units: addingRp.units, managedBy: result.manager || undefined }}
          onClose={() => setAdding(null)}
          onSaved={(p) => { assign(addingRp.label, p); toast('Added ' + p.name + ' and moved its lines there') }}
        />
      )}

      <div className="db-import-bar">
        <div className="db-sub" style={{ flex: 1, minWidth: 0 }}>
          <b style={{ color: 'var(--db-text)' }}>{ready.length} ready</b>
          {needsProperty ? <> &middot; {needsProperty} need a property (left out)</> : null}
        </div>
        <button type="button" className="db-btn db-btn-primary" disabled={!ready.length || busy} onClick={() => void commit()}><Check /> {busy ? 'Adding…' : 'Add ' + ready.length}</button>
      </div>
    </div>
  )
}

function ReportRow({ l, db, onChange }: { l: ReviewLine; db: DB; onChange: (p: Partial<ReviewLine>) => void }) {
  const prop = db.properties.find((p) => p.id === l.propertyId)
  const cat = categoryById(l.categoryId)
  const off = !l.include
  return (
    <div className={'db-imp' + (off ? ' is-skipped' : '')}>
      <div className="db-imp-top">
        <input type="checkbox" checked={l.include} onChange={(e) => onChange({ include: e.target.checked })} aria-label="Add this line" style={{ marginTop: 4, flex: 'none' }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <input className="db-imp-payee" value={l.payee} onChange={(e) => onChange({ payee: e.target.value })} aria-label="Payee" disabled={off} />
          <div className="db-imp-raw" title={l.description}>{fmtDate(l.date)} &middot; {l.description}</div>
        </div>
        <div className={'db-num db-imp-amt ' + (l.kind === 'income' ? 'db-income' : '')}>{fmtMoney(l.kind === 'income' ? l.cents : -l.cents, { sign: l.kind === 'income' })}</div>
      </div>
      {!off && (
        <div className="db-imp-fields">
          <select className="db-select" aria-label="Property" value={l.propertyId} onChange={(e) => onChange({ propertyId: e.target.value, unitId: '' })}>
            <option value="">Which property?</option>
            {db.properties.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {prop && prop.units.length > 1 && (
            <select className="db-select" aria-label="Unit" value={l.unitId} onChange={(e) => onChange({ unitId: e.target.value })}>
              <option value="">Whole property</option>
              {prop.units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          )}
          <select className="db-select" aria-label="Category" value={l.categoryId} onChange={(e) => {
            const c = categoryById(e.target.value)
            onChange({ categoryId: e.target.value as ReviewLine['categoryId'], kind: c.kind, confidence: 'high', why: '' })
          }}>
            <optgroup label="Money in">{PICKABLE.filter((c) => c.kind === 'income').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
            <optgroup label="Money out">{PICKABLE.filter((c) => c.kind === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          </select>
        </div>
      )}
      {(l.duplicateOf || (!off && (l.confidence !== 'high' || !cat.pl))) && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          {l.duplicateOf && <span className="db-pill db-pill-muted">Already in your books ({fmtDate(l.duplicateOf.date)}, {l.duplicateOf.account || 'no account'})</span>}
          {!off && l.confidence !== 'high' && <span className={'db-pill ' + (l.confidence === 'low' ? 'db-pill-expense' : 'db-pill-brand')}>{l.confidence === 'low' ? 'Check this' : 'Best guess'}</span>}
          {!off && !cat.pl && <span className="db-pill db-pill-muted">Not income or expense</span>}
          {!off && l.why && <span className="db-faint">{l.why}</span>}
        </div>
      )}
    </div>
  )
}

function Reading({ fileName, started }: { fileName: string; started: number }) {
  const [now, setNow] = useState(started)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const secs = Math.max(0, Math.round((now - started) / 1000))
  const msg = secs < 15 ? 'Reading every line…' : secs < 40 ? 'Matching lines to your properties…' : secs < 80 ? 'Sorting into tax categories…' : 'Long report. Almost there…'
  return (
    <div className="db-page" style={{ gap: 14, maxWidth: 640 }}>
      <div className="db-card db-card-pad" style={{ textAlign: 'center', display: 'grid', gap: 10, justifyItems: 'center', padding: '40px 20px' }}>
        <span className="db-brand-mark db-pulse"><Sparkles size={20} /></span>
        <h1 className="db-h2" style={{ margin: 0 }}>{msg}</h1>
        <div className="db-sub">{fileName} &middot; {secs}s</div>
        <div className="db-faint" style={{ fontSize: 13 }}>Usually under a minute. Keep this page open.</div>
      </div>
    </div>
  )
}
