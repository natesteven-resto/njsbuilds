'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, CircleHelp, FileText, FileUp, Landmark, RotateCcw, SlidersHorizontal, Undo2 } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { useUI } from '../../_components/ui'
import { guessColumns, LOAN_CATEGORY, parseCSV, readLines, ruleKey, suggest, type BankLine, type ColumnMap, type MatchSource, type Suggestion } from '../../_lib/bank'
import { categoriesFor } from '../../_lib/categories'
import { fmtDate } from '../../_lib/dates'
import { splitPayment, splitTransactions } from '../../_lib/loans'
import { handOff, isBankFile } from '../../_lib/handoff'
import { fmtMoney } from '../../_lib/money'
import { importBankTransactions, removeTransactions, useDB, useHydrated } from '../../_lib/store'
import type { BankRule, DB } from '../../_lib/types'

interface Item { line: BankLine; key: string; s: Suggestion }
type Filter = 'needs' | 'ready' | 'skipped' | 'all'

const stateOf = (s: Suggestion) => (s.skip ? 'skipped' : s.propertyId && s.categoryId ? 'ready' : 'needs')

const SOURCE_PILL: Partial<Record<MatchSource, string>> = {
  rule: 'db-pill-brand', tenant: 'db-pill-income', history: 'db-pill-brand', guess: 'db-pill-muted', duplicate: 'db-pill-muted', you: 'db-pill-brand', copied: 'db-pill-brand',
}

function build(rows: string[][], map: ColumnMap, db: DB): { items: Item[]; dropped: number } {
  const { lines, dropped } = readLines(rows, map)
  const s = suggest(lines, db)
  return { items: lines.map((line, i) => ({ line, key: ruleKey(line.kind, line.text), s: s[i] })), dropped }
}

export default function ImportPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const { toast } = useUI()
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)

  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<string[][]>([])
  const [map, setMap] = useState<ColumnMap | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [dropped, setDropped] = useState(0)
  const [error, setError] = useState('')
  const [account, setAccount] = useState('')
  const [filter, setFilter] = useState<Filter>('needs')
  const [showCols, setShowCols] = useState(false)
  const [done, setDone] = useState<{ ids: string[]; rules: number; lines: number; loans: number } | null>(null)

  const properties = useMemo(() => db.properties.filter((p) => !p.archived), [db.properties])
  const acct = account || db.settings.lastAccount || db.settings.accounts[0] || ''

  const counts = useMemo(() => {
    const c = { needs: 0, ready: 0, skipped: 0, all: items.length }
    for (const it of items) c[stateOf(it.s)]++
    return c
  }, [items])

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (properties.length === 0) return <EmptyState />

  const load = (nextRows: string[][], nextMap: ColumnMap) => {
    const r = build(nextRows, nextMap, db)
    setMap(nextMap)
    setItems(r.items)
    setDropped(r.dropped)
    if (!r.items.length) {
      setShowCols(true)
      setError('No transactions found with these columns. Pick the right ones below.')
    }
    const c = { needs: 0, ready: 0, skipped: 0 }
    for (const it of r.items) c[stateOf(it.s)]++
    setFilter(c.needs ? 'needs' : 'ready')
  }

  const onFile = async (file: File) => {
    setError('')
    setDone(null)
    if (!isBankFile(file)) { handOff(file); router.push('/propman/import/manager'); return }
    if (file.size > 5_000_000) { setError('That file is too big. Export a shorter date range (a few months at a time works well).'); return }
    const text = await file.text()
    if (/<OFX>|OFXHEADER/i.test(text)) { setError('That’s a Quicken/OFX file. In your bank’s download options, pick CSV (or “Spreadsheet / Excel”) instead.'); return }
    const parsed = parseCSV(text)
    if (parsed.length < 2) { setError('That file doesn’t look like a list of transactions. Make sure it’s the CSV download from your bank.'); return }
    setFileName(file.name)
    setRows(parsed)
    const guess = guessColumns(parsed)
    if (!guess) {
      setShowCols(true)
      load(parsed, { headerRow: 0, date: 0, description: 1, amount: 2, debit: -1, credit: -1, flip: false })
      setError('We couldn’t tell which column is which. Pick them below.')
      return
    }
    setShowCols(false)
    load(parsed, guess)
  }

  const reset = () => { setShowCols(false); setRows([]); setItems([]); setMap(null); setFileName(''); setError(''); setDone(null); if (fileRef.current) fileRef.current.value = '' }

  /** Change one row; rows from the same merchant the user hasn't touched follow along. */
  const change = (idx: number, patch: Partial<Suggestion>) => {
    setItems((all) => {
      const target = all[idx]
      const nextS: Suggestion = { ...target.s, ...patch, source: 'you', why: '' }
      return all.map((it, i) => {
        if (i === idx) return { ...it, s: nextS }
        if (it.key !== target.key || it.s.source === 'you' || it.s.source === 'duplicate') return it
        return { ...it, s: { ...it.s, propertyId: nextS.propertyId, unitId: nextS.unitId, categoryId: nextS.categoryId, loanId: nextS.loanId, payee: nextS.payee, skip: nextS.skip, source: 'copied', why: 'Same as your pick above' } }
      })
    })
  }

  const skipRest = () => setItems((all) => all.map((it) => (stateOf(it.s) === 'needs' ? { ...it, s: { ...it.s, skip: true, source: 'bulk', why: 'Skipped' } } : it)))

  const commit = () => {
    const ready = items.filter((it) => stateOf(it.s) === 'ready')
    const rules: BankRule[] = []
    const seen = new Set<string>()
    for (const it of items) {
      if ((it.s.source !== 'you' && it.s.source !== 'copied') || seen.has(it.key)) continue
      seen.add(it.key)
      if (it.s.skip) rules.push({ key: it.key, skip: true })
      else if (it.s.propertyId && it.s.categoryId) rules.push({ key: it.key, propertyId: it.s.propertyId, unitId: it.s.unitId || undefined, categoryId: it.s.categoryId, payee: it.s.payee, loanId: it.s.loanId })
    }
    // Mortgage payments become interest + principal (+ escrow) rows. Oldest first, so each month's
    // interest uses the balance after the previous month's principal.
    const work = { ...db, transactions: [...db.transactions] }
    const rows: Parameters<typeof importBankTransactions>[0] = []
    for (const it of [...ready].sort((a, b) => a.line.date.localeCompare(b.line.date))) {
      const loan = it.s.loanId ? db.loans.find((l) => l.id === it.s.loanId) : undefined
      if (!loan) {
        rows.push({
          date: it.line.date, propertyId: it.s.propertyId, unitId: it.s.unitId || undefined, kind: it.line.kind, categoryId: it.s.categoryId,
          amount: it.line.amount, payee: it.s.payee, memo: '', account: acct, bankText: it.line.text,
        })
        continue
      }
      const parts = splitTransactions(loan, splitPayment(work, loan, it.line.amount, it.line.date), { date: it.line.date, account: acct, bankText: it.line.text })
      rows.push(...parts)
      work.transactions.push(...parts.map((p, i) => ({ ...p, id: 'tmp' + it.line.n + ':' + i, createdAt: 0, updatedAt: 0 })))
    }
    const txs = importBankTransactions(rows, rules)
    setDone({ ids: txs.map((t) => t.id), rules: rules.length, lines: ready.length, loans: ready.filter((it) => it.s.loanId).length })
    setItems([])
    setRows([])
  }

  const undo = () => {
    if (!done) return
    removeTransactions(done.ids)
    toast('Import undone. ' + done.lines + ' transactions removed.')
    reset()
  }

  // ── Done ──
  if (done) {
    return (
      <div className="db-page" style={{ gap: 14, maxWidth: 640 }}>
        <div className="db-card db-card-pad" style={{ textAlign: 'center', display: 'grid', gap: 10, justifyItems: 'center', padding: '32px 20px' }}>
          <span className="db-avatar" style={{ background: 'var(--db-income)', width: 48, height: 48 }}><Check /></span>
          <h1 className="db-h1 db-display" style={{ margin: 0 }}>Added {done.lines} transaction{done.lines === 1 ? '' : 's'}</h1>
          {done.loans > 0 && <p className="db-sub" style={{ margin: 0 }}>{done.loans} mortgage payment{done.loans === 1 ? ' was' : 's were'} split into interest and principal.</p>}
          <p className="db-sub" style={{ margin: 0 }}>
            {done.rules ? <>PropMan remembered {done.rules} of your choices, so next time those sort themselves.</> : <>Next time, PropMan will recognize these.</>}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
            <Link className="db-btn db-btn-primary" href="/propman/transactions">See transactions</Link>
            <button type="button" className="db-btn" onClick={reset}><FileUp /> Import another file</button>
            <button type="button" className="db-btn db-btn-ghost" onClick={undo}><Undo2 /> Undo</button>
          </div>
        </div>
      </div>
    )
  }

  // ── Pick a file ──
  if (!items.length && !showCols) {
    return (
      <div className="db-page" style={{ gap: 14, maxWidth: 640 }}>
        <div className="db-head">
          <div>
            <h1 className="db-h1 db-display">Import</h1>
            <div className="db-sub">Drop in your bank&rsquo;s download or your property manager&rsquo;s statement. PropMan sorts every line and shows you before anything is saved.</div>
          </div>
        </div>

        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 14 }}>
          <div className="db-field">
            <label className="db-label" htmlFor="imp-acct">Bank account <span className="db-faint">(for bank files)</span></label>
            <select id="imp-acct" className="db-select" value={acct} onChange={(e) => setAccount(e.target.value)}>
              {db.settings.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <label className="db-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void onFile(f) }}>
            <Landmark />
            <b>Choose a file</b>
            <span>Bank CSV, or a manager statement (PDF, photo, Excel, Word) — or drag it here</span>
            <input ref={fileRef} type="file" accept=".csv,text/csv,.txt,text/plain,.pdf,application/pdf,image/*,.xlsx,.xlsm,.xls,.tsv,.docx,.eml,.html,.htm" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f) }} />
          </label>
          {error && <div className="db-error" role="alert">{error}</div>}
          <p className="db-faint" style={{ fontSize: 13, margin: 0 }}>Bank files are read right here on your device. Manager statements are read by Claude (Anthropic&rsquo;s AI). Nothing is added until you approve it.</p>
        </div>

        <Link href="/propman/import/manager" className="db-card db-card-pad db-li" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <FileText size={20} className="db-brandc" style={{ flex: 'none' }} />
          <span className="db-li-main">
            <span className="db-li-title" style={{ display: 'block' }}>Manager statement that came as a CSV?</span>
            <span className="db-li-sub" style={{ display: 'block' }}>Open the manager report reader and drop it in there.</span>
          </span>
        </Link>

        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 8 }}>
          <b style={{ display: 'flex', alignItems: 'center', gap: 8 }}><CircleHelp size={17} className="db-brandc" /> Where do I get the file?</b>
          <ol className="db-steps">
            <li>Sign in to your bank’s website (on a computer is easiest).</li>
            <li>Open the account, then look for <b>Download</b> or <b>Export</b> near the transactions list.</li>
            <li>Choose <b>CSV</b> (sometimes called “Spreadsheet” or “Excel”) and the dates you want.</li>
            <li>Come back here and choose that file.</li>
          </ol>
          <p className="db-faint" style={{ fontSize: 13, margin: 0 }}>Already-entered payments are spotted and left out, so overlapping dates are fine.</p>
        </div>
      </div>
    )
  }

  // ── Review ──
  const header = map && map.headerRow >= 0 ? rows[map.headerRow] : null
  const width = Math.max(...rows.slice(0, 10).map((r) => r.length))
  const sample = rows[(map?.headerRow ?? -1) + 1] ?? []
  const colName = (i: number) => (header?.[i] || 'Column ' + (i + 1)) + (sample[i] ? ' (' + sample[i].slice(0, 18) + ')' : '')
  const colSelect = (label: string, value: number, onChange: (v: number) => void, allowNone = false) => (
    <div className="db-field">
      <label className="db-label">{label}</label>
      <select className="db-select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {allowNone && <option value={-1}>None</option>}
        {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{colName(i)}</option>)}
      </select>
    </div>
  )
  const setCols = (patch: Partial<ColumnMap>) => { if (map) { setError(''); load(rows, { ...map, ...patch }) } }

  const dates = items.map((i) => i.line.date).sort()
  const shown = items.map((it, idx) => ({ it, idx })).filter(({ it }) => filter === 'all' || stateOf(it.s) === filter)

  return (
    <div className="db-page" style={{ gap: 14 }}>
      <div className="db-head">
        <div>
          <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={reset} style={{ marginLeft: -10 }}><ArrowLeft /> Different file</button>
          <h1 className="db-h1 db-display">Review {items.length} line{items.length === 1 ? '' : 's'}</h1>
          <div className="db-sub db-num">
            {fileName}{dates.length ? ' · ' + fmtDate(dates[0]) + ' – ' + fmtDate(dates[dates.length - 1], { year: true }) : ''} &middot; {acct}
            {dropped ? <span className="db-faint"> &middot; {dropped} non-transaction row{dropped === 1 ? '' : 's'} ignored</span> : null}
          </div>
        </div>
        <button type="button" className="db-btn db-btn-sm" onClick={() => setShowCols((v) => !v)} aria-expanded={showCols}><SlidersHorizontal /> Columns</button>
      </div>

      {error && <div className="db-error" role="alert">{error}</div>}

      {showCols && map && (
        <div className="db-card db-card-pad" style={{ display: 'grid', gap: 12 }}>
          <div className="db-sub">Numbers look wrong? Tell PropMan which column is which.</div>
          <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            {colSelect('Date', map.date, (v) => setCols({ date: v }))}
            {colSelect('Description', map.description, (v) => setCols({ description: v }))}
            {colSelect('Amount', map.amount, (v) => setCols({ amount: v, ...(v >= 0 ? { debit: -1, credit: -1 } : {}) }), true)}
            {map.amount < 0 && colSelect('Money out', map.debit, (v) => setCols({ debit: v }), true)}
            {map.amount < 0 && colSelect('Money in', map.credit, (v) => setCols({ credit: v }), true)}
            <div className="db-field">
              <label className="db-label">First row of data</label>
              <select className="db-select" value={map.headerRow} onChange={(e) => setCols({ headerRow: Number(e.target.value) })}>
                <option value={-1}>Row 1 (no header)</option>
                {rows.slice(0, 15).map((r, i) => <option key={i} value={i}>Row {i + 2} (header: {r.slice(0, 3).join(', ').slice(0, 30)})</option>)}
              </select>
            </div>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
            <input type="checkbox" checked={map.flip} onChange={(e) => setCols({ flip: e.target.checked })} />
            Positive numbers are money <b>out</b> (most credit card files)
          </label>
        </div>
      )}

      <div className="db-seg db-seg-scroll" role="group" aria-label="Show">
        <button type="button" aria-pressed={filter === 'needs'} onClick={() => setFilter('needs')}>Needs you {counts.needs}</button>
        <button type="button" aria-pressed={filter === 'ready'} onClick={() => setFilter('ready')}>Ready {counts.ready}</button>
        <button type="button" aria-pressed={filter === 'skipped'} onClick={() => setFilter('skipped')}>Skipped {counts.skipped}</button>
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
      </div>

      {filter === 'needs' && counts.needs > 0 && (
        <div className="db-sub" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          Pick a property and category. Others from the same place fill in automatically.
          {counts.needs > 3 && <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={skipRest}>Skip all {counts.needs} (not rental)</button>}
        </div>
      )}

      <div className="db-list">
        {shown.length === 0 && (
          <div className="db-allclear">
            <Check />
            <div>{filter === 'needs' ? 'Everything is sorted.' : 'Nothing here.'}</div>
          </div>
        )}
        {shown.map(({ it, idx }) => <ImportRow key={it.line.n} it={it} db={db} onChange={(p) => change(idx, p)} />)}
      </div>

      <div className="db-import-bar">
        <div className="db-sub" style={{ flex: 1, minWidth: 0 }}>
          <b style={{ color: 'var(--db-text)' }}>{counts.ready} ready</b>
          {counts.needs ? <> &middot; {counts.needs} still need you (left out)</> : null}
          {counts.skipped ? <> &middot; {counts.skipped} skipped</> : null}
        </div>
        <button type="button" className="db-btn db-btn-primary" disabled={!counts.ready} onClick={commit}><Check /> Add {counts.ready}</button>
      </div>
    </div>
  )
}

function ImportRow({ it, db, onChange }: { it: Item; db: DB; onChange: (p: Partial<Suggestion>) => void }) {
  const { line, s } = it
  const state = stateOf(s)
  const prop = db.properties.find((p) => p.id === s.propertyId)
  const cats = categoriesFor(line.kind)
  const loans = line.kind === 'expense' ? db.loans.filter((l) => l.propertyId === s.propertyId && !l.closed) : []
  const pill = SOURCE_PILL[s.source]
  return (
    <div className={'db-imp' + (state === 'skipped' ? ' is-skipped' : '')}>
      <div className="db-imp-top">
        <div style={{ minWidth: 0, flex: 1 }}>
          <input className="db-imp-payee" value={s.payee} onChange={(e) => onChange({ payee: e.target.value })} aria-label="Payee" disabled={state === 'skipped'} />
          <div className="db-imp-raw">{fmtDate(line.date)} &middot; {line.text}</div>
        </div>
        <div className={'db-num db-imp-amt ' + (line.kind === 'income' ? 'db-income' : '')}>{fmtMoney(line.kind === 'income' ? line.amount : -line.amount, { sign: line.kind === 'income' })}</div>
      </div>
      {s.skip ? (
        <div className="db-imp-skip">
          <span className="db-pill db-pill-muted">{s.why || 'Skipped'}</span>
          <button type="button" className="db-btn db-btn-ghost db-btn-sm" onClick={() => onChange({ skip: false })}><RotateCcw /> {s.source === 'duplicate' ? 'Add anyway' : 'Don’t skip'}</button>
        </div>
      ) : (
        <div className="db-imp-fields">
          <select className="db-select" aria-label="Property" value={s.propertyId} onChange={(e) => (e.target.value === '__skip' ? onChange({ skip: true }) : onChange({ propertyId: e.target.value, unitId: undefined, loanId: undefined, ...(s.loanId ? { categoryId: '' } : {}) }))}>
            <option value="">Which property?</option>
            {db.properties.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="__skip">Not a rental — skip</option>
          </select>
          {prop && prop.units.length > 1 && !s.loanId && (
            <select className="db-select" aria-label="Unit" value={s.unitId ?? ''} onChange={(e) => onChange({ unitId: e.target.value || undefined })}>
              <option value="">Whole property</option>
              {prop.units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          )}
          <select className="db-select" aria-label="Category" value={s.loanId ? 'loan:' + s.loanId : s.categoryId} onChange={(e) => {
            const v = e.target.value
            if (v.startsWith('loan:')) {
              const loan = loans.find((l) => l.id === v.slice(5))
              onChange({ categoryId: LOAN_CATEGORY, loanId: loan?.id, unitId: undefined, payee: loan?.lender || s.payee })
            } else onChange({ categoryId: v, loanId: undefined })
          }}>
            <option value="">{line.kind === 'income' ? 'What is this money?' : 'What was it for?'}</option>
            {loans.map((l) => <option key={l.id} value={'loan:' + l.id}>Mortgage payment, split ({l.lender})</option>)}
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {s.why && pill && <span className={'db-pill ' + pill} style={{ alignSelf: 'center' }}>{s.why}</span>}
        </div>
      )}
    </div>
  )
}
