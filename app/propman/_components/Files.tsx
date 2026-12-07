'use client'
/* eslint-disable @next/next/no-img-element -- on-device blob: URLs, nothing for next/image to optimize */

// Files: the inbox card for a file that needs a few words, the list row, the detail sheet, and the add button.

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, Download, FileText, ImageOff, Link2, Loader2, Sparkles, Trash2, Upload, X, Mail, Copy } from 'lucide-react'
import { CATEGORIES, categoryById } from '../_lib/categories'
import { useCloudStatus } from '../_lib/cloud'
import { fmtDate, today } from '../_lib/dates'
import { addFiles, readDoc, useReadState } from '../_lib/docintake'
import { useInboxAddress } from '../_lib/inbox'
import { attentionReason, entryLine, fileItems, KEEP_KINDS, matchesFor, type FileItem } from '../_lib/docs'
import { saveFile, uploadFile, useFile, waitingUploads } from '../_lib/files'
import { missingReceipts, receiptReason, receiptsSince } from '../_lib/receipts'
import { centsToInput, fmtMoney, parseMoney } from '../_lib/money'
import { attachReceipt, deleteDoc, enterDoc, restoreDoc, setNoReceipt, unenterDoc, updateDoc, useDB, usedFileIds } from '../_lib/store'
import { DOC_KINDS, type DB, type Doc, type DocKind, type TxKind } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'

export const kindLabel = (k: DocKind) => DOC_KINDS.find((x) => x.id === k)?.label ?? 'File'

/** Can this person add files and have them read? */
export function useFileAccess() {
  const cloud = useCloudStatus()
  const db = useDB()
  const viewOnly = cloud.role === 'viewer'
  return { canAdd: !viewOnly && db.properties.length > 0, canRead: !!cloud.bookId && !viewOnly }
}

// ── Thumbnail ───────────────────────────────────────────────────

export function FileThumb({ fileId, size = 56, onClick }: { fileId: string; size?: number; onClick?: () => void }) {
  const v = useFile(fileId)
  const style = { width: size, height: size }
  const inner = v.state === 'loading'
    ? null
    : v.state === 'missing'
      ? <ImageOff />
      : v.file.type.startsWith('image/') ? <img src={v.url} alt="" /> : <FileText />
  return onClick
    ? <button type="button" className="db-file db-file-doc" style={style} onClick={onClick} aria-label="Open the file">{inner}</button>
    : <span className="db-file db-file-doc" style={style} aria-hidden>{inner}</span>
}

// ── Add files ───────────────────────────────────────────────────

export function AddFiles({ propertyId, compact }: { propertyId?: string; compact?: boolean }) {
  const { toast } = useUI()
  const { canAdd, canRead } = useFileAccess()
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  if (!canAdd) return null

  const add = async (list: FileList | null) => {
    if (!list?.length) return
    setBusy(true)
    const { docs, errors } = await addFiles(list, { propertyId, read: canRead })
    setBusy(false)
    if (input.current) input.current.value = ''
    if (camera.current) camera.current.value = ''
    if (errors.length) toast(errors.join(' '))
    else if (docs.length) toast(canRead ? (docs.length === 1 ? 'Added. Reading it now…' : docs.length + ' files added. Reading them now…') : (docs.length === 1 ? 'Added' : docs.length + ' files added'))
  }

  const pickers = (
    <>
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void add(e.target.files)} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void add(e.target.files)} />
    </>
  )

  if (compact) {
    return (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="db-btn db-btn-sm" onClick={() => input.current?.click()} disabled={busy}>{busy ? <Loader2 className="db-spin" /> : <Upload />} Add files</button>
        <button type="button" className="db-btn db-btn-sm db-btn-ghost db-only-touch" onClick={() => camera.current?.click()} disabled={busy}><Camera /> Take a photo</button>
        {pickers}
      </div>
    )
  }

  return (
    <div
      className="db-drop" role="button" tabIndex={0} style={drag ? { borderColor: 'var(--db-brand)' } : undefined}
      onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click() } }}
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void add(e.dataTransfer.files) }}
    >
      {busy ? <Loader2 className="db-spin" /> : <Upload />}
      <b>Add receipts, bills and documents</b>
      <span>Photos or PDFs, as many as you like. Drag them here or tap to choose.{canRead ? ' PropMan reads each one and fills in the details.' : ''}</span>
      <button type="button" className="db-btn db-btn-sm db-only-touch" style={{ marginTop: 8 }} onClick={(e) => { e.stopPropagation(); camera.current?.click() }}><Camera /> Take a photo</button>
      {pickers}
    </div>
  )
}

// ── Needs attention ─────────────────────────────────────────────

type Choice = TxKind | 'keep'

export function FileReview({ doc, db }: { doc: Doc; db: DB }) {
  const { toast } = useUI()
  const rs = useReadState()
  const isReading = rs.reading(doc.id)
  const readError = rs.error(doc.id)
  const r = doc.read
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState<Choice>(r?.direction === 'income' ? 'income' : r?.direction === 'none' ? 'keep' : 'expense')
  const [propertyId, setPropertyId] = useState(doc.propertyId ?? (db.properties.filter((p) => !p.archived).length === 1 ? db.properties[0].id : ''))
  const [unitId, setUnitId] = useState(doc.unitId ?? '')
  const [categoryId, setCategoryId] = useState(r?.categoryId ?? '')
  const [amount, setAmount] = useState(centsToInput(r?.total ?? 0))
  const [date, setDate] = useState(r?.date || doc.addedOn || today())
  const [payee, setPayee] = useState(r?.vendor ?? '')
  const [memo, setMemo] = useState(r?.summary ?? '')
  const [account, setAccount] = useState(db.settings.lastAccount ?? db.settings.accounts[0] ?? '')
  const [kind, setKind] = useState<DocKind>(KEEP_KINDS.includes(doc.kind) ? doc.kind : 'other')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Split between properties: one entry per property, all carrying this file.
  const [split, setSplit] = useState<SplitRow[] | null>(null)

  // When the reader finishes, take what it found (unless the owner already typed something).
  const [seen, setSeen] = useState(r)
  if (r !== seen) {
    setSeen(r)
    if (r) {
      setChoice(r.direction === 'income' ? 'income' : r.direction === 'none' ? 'keep' : 'expense')
      if (!propertyId && doc.propertyId) setPropertyId(doc.propertyId)
      if (!categoryId && r.categoryId) setCategoryId(r.categoryId)
      if (!amount && r.total) setAmount(centsToInput(r.total))
      if (r.date) setDate(r.date)
      if (!payee) setPayee(r.vendor)
      if (!memo) setMemo(r.summary)
      if (KEEP_KINDS.includes(doc.kind)) setKind(doc.kind)
    }
  }

  const props = db.properties.filter((p) => !p.archived)
  const prop = props.find((p) => p.id === propertyId)
  const matches = useMemo(() => matchesFor(db, doc), [db, doc])
  const cats = CATEGORIES.filter((c) => c.kind === choice && !c.transfer && c.id !== 'depreciation')
  const quick = choice === 'expense' ? ['repairs', 'supplies', 'cleaning_maintenance', 'capital_improvement', 'utilities'] : ['rent', 'other_income']
  const quickIds = [...new Set([...(r?.categoryId && categoryById(r.categoryId).kind === choice ? [r.categoryId] : []), ...quick])]
  const title = r?.vendor || doc.name.replace(/\.[a-z0-9]+$/i, '')
  const facts = [r?.date ? fmtDate(r.date, { year: true }) : '', r?.total ? fmtMoney(r.total) : ''].filter(Boolean).join(' · ')

  const startSplit = () => {
    const others = props.filter((p) => p.id !== propertyId)
    const first = propertyId || props[0]?.id || ''
    const second = (propertyId ? others[0] : props[1])?.id ?? ''
    setSplit(evenly([{ propertyId: first, amount: '' }, { propertyId: second, amount: '' }], parseMoney(amount) ?? 0))
    setUnitId('')
  }

  /** The split as cents per property, or an error to show. */
  const splitParts = (total: number): { propertyId: string; amount: number }[] | string => {
    if (!split) return []
    const parts = split.map((r) => ({ propertyId: r.propertyId, amount: parseMoney(r.amount) ?? 0 }))
    if (parts.some((x) => !x.propertyId)) return 'Pick a property on each line of the split.'
    if (new Set(parts.map((x) => x.propertyId)).size < parts.length) return 'Each property can only be in the split once.'
    if (parts.some((x) => x.amount <= 0)) return 'Give each property part of the amount.'
    const sum = parts.reduce((a, x) => a + x.amount, 0)
    if (sum !== total) return 'The split adds up to ' + fmtMoney(sum) + ', not ' + fmtMoney(total) + '.'
    return parts
  }

  const add = () => {
    setError('')
    if (!split && !propertyId) { setError('Pick the property it’s for.'); return }
    if (!categoryId) { setError('Pick what it was for.'); return }
    const cents = parseMoney(amount)
    if (!cents || cents <= 0) { setError('Enter the amount.'); return }
    if (!date) { setError('Enter the date.'); return }
    const parts = split ? splitParts(cents) : [{ propertyId, amount: cents }]
    if (typeof parts === 'string') { setError(parts); return }
    const base = { kind: choice as TxKind, categoryId, date, payee: payee.trim(), memo: memo.trim(), account }
    const done = enterDoc(doc.id, split ? { propertyId: undefined, unitId: undefined } : { propertyId, unitId: unitId || undefined }, {
      adds: parts.map((x) => ({ ...base, propertyId: x.propertyId, unitId: split ? undefined : unitId || undefined, amount: x.amount })),
    })
    if (done) toast('In the books: ' + categoryById(categoryId).name + (split ? ', split ' + parts.length + ' ways' : ' at ' + (prop?.name ?? 'the property')), { label: 'Undo', onClick: () => unenterDoc(done) })
  }

  const attach = (txId: string) => {
    setError('')
    const t = db.transactions.find((x) => x.id === txId)
    if (!t) return
    if (split) {
      // The bank entry becomes the first property's share; the rest are added beside it.
      const parts = splitParts(t.amount)
      if (typeof parts === 'string') { setError(parts); return }
      const [first, ...rest] = parts
      const cat = categoryId && categoryById(categoryId).kind === t.kind ? categoryId : t.categoryId
      const done = enterDoc(doc.id, { propertyId: undefined, unitId: undefined }, {
        attachTo: t.id, patch: { propertyId: first.propertyId, unitId: undefined, amount: first.amount, categoryId: cat },
        adds: rest.map((x) => ({ kind: t.kind, categoryId: cat, date: t.date, payee: t.payee, memo: t.memo, account: t.account, propertyId: x.propertyId, amount: x.amount })),
      })
      if (done) toast('Attached and split ' + parts.length + ' ways', { label: 'Undo', onClick: () => unenterDoc(done) })
      return
    }
    const done = enterDoc(doc.id, { propertyId: t.propertyId, unitId: t.unitId }, { attachTo: t.id })
    if (done) toast('Receipt attached to the ' + fmtDate(t.date) + ' entry', { label: 'Undo', onClick: () => unenterDoc(done) })
  }

  const keep = () => {
    const before = doc
    updateDoc(doc.id, { noEntry: true, kind, propertyId: propertyId || undefined, unitId: unitId || undefined })
    toast('Kept under ' + (prop?.name ?? 'company-wide files'), { label: 'Undo', onClick: () => updateDoc(before.id, { ...before, noEntry: undefined }) })
  }

  const remove = () => {
    const gone = deleteDoc(doc.id)
    if (gone) toast('Removed', { label: 'Undo', onClick: () => restoreDoc(gone) })
  }

  return (
    <div className="db-card db-fr">
      <div className="db-fr-top">
        <FileThumb fileId={doc.fileId} size={64} onClick={() => setOpen(true)} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="db-li-title">{title}</div>
          {facts && <div className="db-li-sub">{facts}</div>}
          {r?.summary && <div className="db-fr-summary">{r.summary}</div>}
          {doc.note && <div className="db-li-sub">{doc.note}</div>}
          <div style={{ marginTop: 4 }}>
            {isReading
              ? <span className="db-pill db-pill-muted"><Loader2 className="db-spin" style={{ width: 12, height: 12 }} /> Reading it…</span>
              : <span className="db-pill db-pill-brand">{attentionReason(doc)}</span>}
          </div>
        </div>
        {!confirmDelete
          ? <button type="button" className="db-btn db-btn-ghost db-btn-icon db-btn-sm" onClick={() => setConfirmDelete(true)} aria-label={'Remove ' + title}><Trash2 /></button>
          : <button type="button" className="db-btn db-btn-danger db-btn-sm" onClick={remove}>Remove</button>}
      </div>

      {readError && !isReading && (
        <div className="db-help">Couldn&rsquo;t read it: {readError} Fill it in below, or <button type="button" className="db-linkbtn" onClick={() => void readDoc(doc.id)}>try again</button>.</div>
      )}
      {r?.notes.length ? <ul className="db-fr-notes">{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}

      {choice !== 'keep' && matches.length > 0 && (
        <div className="db-fr-match">
          <div className="db-label" style={{ marginBottom: 6 }}><Link2 size={14} style={{ verticalAlign: -2 }} /> Already in your books? Attach it instead of adding it twice.</div>
          {matches.map((t) => {
            const p = db.properties.find((x) => x.id === t.propertyId)
            return (
              <div key={t.id} className="db-fr-matchrow">
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{t.payee || categoryById(t.categoryId).name}</b>
                  <span className="db-li-sub" style={{ display: 'block' }}>{fmtDate(t.date)} · {fmtMoney(t.amount)} · {categoryById(t.categoryId).name}{p ? ' · ' + p.name : ''}</span>
                </span>
                <button type="button" className="db-btn db-btn-sm db-btn-primary" onClick={() => attach(t.id)}><Check /> {split ? 'Attach and split' : 'Attach'}</button>
              </div>
            )
          })}
        </div>
      )}

      <div className="db-seg db-seg-scroll" role="group" aria-label="What is it" style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={choice === 'expense'} className={choice === 'expense' ? 'db-expense' : ''} onClick={() => { setChoice('expense'); if (categoryById(categoryId).kind !== 'expense') setCategoryId('') }}>Money out</button>
        <button type="button" aria-pressed={choice === 'income'} className={choice === 'income' ? 'db-income' : ''} onClick={() => { setChoice('income'); if (categoryById(categoryId).kind !== 'income') setCategoryId('') }}>Money in</button>
        <button type="button" aria-pressed={choice === 'keep'} onClick={() => setChoice('keep')}>Just keep it</button>
      </div>

      {split && choice !== 'keep' ? (
        <SplitEditor rows={split} setRows={setSplit} total={parseMoney(amount) ?? 0} db={db} />
      ) : (
      <div className="db-field">
        <span className="db-label">Property</span>
        <div className="db-chips">
          {props.map((p) => (
            <button key={p.id} type="button" className="db-chip db-chip-sm" aria-pressed={propertyId === p.id} onClick={() => { setPropertyId(p.id); setUnitId('') }}>
              <span className="db-dot" style={{ background: p.color }} />{p.name}
            </button>
          ))}
          {choice === 'keep' && <button type="button" className="db-chip db-chip-sm" aria-pressed={!propertyId} onClick={() => { setPropertyId(''); setUnitId('') }}>All properties</button>}
        </div>
        {prop && prop.units.length > 1 && (
          <div className="db-chips" style={{ marginTop: 6 }}>
            <button type="button" className="db-chip db-chip-sm" aria-pressed={!unitId} onClick={() => setUnitId('')}>Whole property</button>
            {prop.units.map((u) => <button key={u.id} type="button" className="db-chip db-chip-sm" aria-pressed={unitId === u.id} onClick={() => setUnitId(u.id)}>{u.label}</button>)}
          </div>
        )}
        {choice !== 'keep' && props.length > 1 && (
          <button type="button" className="db-linkbtn" style={{ justifySelf: 'start', marginTop: 6, fontSize: 13 }} onClick={startSplit}>Split it between properties</button>
        )}
      </div>
      )}

      {choice === 'keep' ? (
        <div className="db-field">
          <span className="db-label">What is it?</span>
          <div className="db-chips">
            {KEEP_KINDS.map((k) => <button key={k} type="button" className="db-chip db-chip-sm" aria-pressed={kind === k} onClick={() => setKind(k)}>{kindLabel(k)}</button>)}
          </div>
        </div>
      ) : (
        <>
          <div className="db-field">
            <span className="db-label">What was it for?</span>
            <div className="db-chips">
              {quickIds.map((id) => <button key={id} type="button" className="db-chip db-chip-sm" aria-pressed={categoryId === id} onClick={() => setCategoryId(id)}>{categoryById(id).name}</button>)}
              <select className="db-select" style={{ width: 'auto', height: 30, fontSize: 13 }} aria-label="Other category" value={quickIds.includes(categoryId) ? '' : categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Something else…</option>
                {cats.filter((c) => !quickIds.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {categoryId && <div className="db-help" style={{ marginTop: 4 }}>
              {r?.categoryId === categoryId && r.why ? r.why : categoryById(categoryId).hint}
            </div>}
          </div>
          <div className="db-grid2">
            <div className="db-field">
              <label className="db-label" htmlFor={'fa-' + doc.id}>Amount</label>
              <input id={'fa-' + doc.id} className="db-input db-num" inputMode="decimal" placeholder="$0.00" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
            </div>
            <div className="db-field">
              <label className="db-label" htmlFor={'fd-' + doc.id}>Date</label>
              <input id={'fd-' + doc.id} type="date" className="db-input db-num" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="db-field">
              <label className="db-label" htmlFor={'fp-' + doc.id}>{choice === 'income' ? 'From' : 'Paid to'}</label>
              <input id={'fp-' + doc.id} className="db-input" value={payee} onChange={(e) => setPayee(e.target.value)} placeholder={choice === 'income' ? 'Who paid' : 'Store or company'} autoComplete="off" />
            </div>
            <div className="db-field">
              <label className="db-label" htmlFor={'fc-' + doc.id}>Paid {choice === 'income' ? 'into' : 'from'}</label>
              <select id={'fc-' + doc.id} className="db-select" value={account} onChange={(e) => setAccount(e.target.value)}>
                {db.settings.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
          </div>
          <div className="db-field">
            <label className="db-label" htmlFor={'fm-' + doc.id}>Note</label>
            <input id={'fm-' + doc.id} className="db-input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="What it was for (optional)" autoComplete="off" />
          </div>
        </>
      )}

      {error && <div className="db-error" role="alert">{error}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {choice === 'keep'
          ? <button type="button" className="db-btn db-btn-primary" onClick={keep}><Check /> Keep it{prop ? ' under ' + prop.name : ''}</button>
          : <button type="button" className="db-btn db-btn-primary" onClick={add}><Check /> Add to the books</button>}
      </div>
      {open && <FilePreviewModal fileId={doc.fileId} title={title} onClose={() => setOpen(false)} />}
    </div>
  )
}

// ── Files only on this device ───────────────────────────────────

/** Files the books use that never reached the account, so the phone app and other computers can't open them. */
export function UploadWaiting({ db }: { db: DB }) {
  const cloud = useCloudStatus()
  const signedIn = cloud.state === 'synced' || cloud.state === 'saving'
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const used = useMemo(() => usedFileIds(db), [db])
  useEffect(() => {
    if (!signedIn) return
    let live = true
    void waitingUploads(used).then((l) => { if (live) setCount(l.length) })
    return () => { live = false }
  }, [signedIn, used, busy])
  if (!signedIn || !count) return null
  const go = async () => {
    setBusy(true)
    setError(null)
    let failed: string | null = null
    for (const f of await waitingUploads(used)) failed = (await uploadFile(f)) ?? failed
    setError(failed)
    setBusy(false)
  }
  return (
    <div className="db-card db-card-pad" style={{ display: 'grid', gap: 8, borderColor: 'var(--db-warn, #d98a00)' }}>
      <div className="db-label"><Upload size={14} style={{ verticalAlign: -2 }} /> {count === 1 ? '1 file is' : count + ' files are'} only on this device</div>
      <div className="db-help">They haven&rsquo;t reached your account yet, so the iPhone app and other computers can&rsquo;t open them. Keep this page open, or upload them now.</div>
      {error && <div className="db-help" style={{ color: 'var(--db-bad, #c0392b)' }}>{error}</div>}
      <div><button type="button" className="db-btn db-btn-sm" disabled={busy} onClick={() => void go()}>{busy ? <Loader2 className="db-spin" /> : <Upload />} Upload now</button></div>
    </div>
  )
}

// ── Email address for receipts ──────────────────────────────────

export function InboxCard() {
  const { toast } = useUI()
  const { address, renew } = useInboxAddress()
  const [confirm, setConfirm] = useState(false)
  if (!address) return null
  const copy = async () => {
    try { await navigator.clipboard.writeText(address); toast('Address copied') } catch { toast('Couldn’t copy. Press and hold the address to copy it.') }
  }
  return (
    <div className="db-card db-card-pad" style={{ display: 'grid', gap: 8 }}>
      <div className="db-label"><Mail size={14} style={{ verticalAlign: -2 }} /> Email receipts here</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <code className="db-num" style={{ fontSize: 14, wordBreak: 'break-all', userSelect: 'all' }}>{address}</code>
        <button type="button" className="db-btn db-btn-sm" onClick={() => void copy()}><Copy /> Copy</button>
      </div>
      <div className="db-help">
        Forward e-receipts and bills (Home Depot, Amazon, the water company) to this address, or set your email to forward them automatically. They show up here under Needs attention, already read. Save it as a contact named &ldquo;PropMan receipts&rdquo;.
        {' '}{!confirm
          ? <button type="button" className="db-linkbtn" onClick={() => setConfirm(true)}>Getting spam?</button>
          : <>Get a new address? The old one stops working. <button type="button" className="db-linkbtn" onClick={() => { void renew(); setConfirm(false) }}>Yes, new address</button></>}
      </div>
    </div>
  )
}

// ── Missing receipts ────────────────────────────────────────────

export function MissingReceipts({ db }: { db: DB }) {
  const { toast } = useUI()
  const { canAdd, canRead } = useFileAccess()
  const list = useMemo(() => missingReceipts(db, { since: receiptsSince(today()) }), [db])
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const target = useRef<string | null>(null)
  if (!canAdd || !list.length) return null
  const shown = all ? list : list.slice(0, 5)
  const total = list.reduce((a, t) => a + t.amount, 0)

  const pick = (txId: string) => { target.current = txId; input.current?.click() }
  const got = async (files: FileList | null) => {
    const txId = target.current
    const f = files?.[0]
    if (input.current) input.current.value = ''
    if (!txId || !f) return
    setBusy(txId)
    const r = await saveFile(f)
    setBusy(null)
    if (!r.ok) { toast(r.error); return }
    const doc = attachReceipt(txId, r.id, f.name)
    if (doc && canRead) void readDoc(doc.id)
    toast('Receipt attached')
  }
  const none = (txId: string) => {
    setNoReceipt(txId, true)
    toast('Marked as no receipt', { label: 'Undo', onClick: () => setNoReceipt(txId, false) })
  }

  return (
    <section id="missing" style={{ display: 'grid', gap: 10 }}>
      <h2 className="db-h2">Missing receipts <span className="db-count" style={{ marginLeft: 6 }}>{list.length}</span></h2>
      <div className="db-help" style={{ marginTop: -4 }}>
        Expenses of $75 or more with nothing attached ({fmtMoney(total)} in all). If the IRS ever asks, a receipt or invoice is your proof. Add a photo of it, or tap No receipt if there isn&rsquo;t one.
      </div>
      <div className="db-list">
        {shown.map((t) => {
          const p = db.properties.find((x) => x.id === t.propertyId)
          const why = receiptReason(t)
          return (
            <div key={t.id} className="db-li" style={{ cursor: 'default', flexWrap: 'wrap' }}>
              <span className="db-li-main">
                <span className="db-li-title" style={{ display: 'block' }}>{t.payee || categoryById(t.categoryId).name}</span>
                <span className="db-li-sub" style={{ display: 'block' }}>{fmtDate(t.date, { year: true })} · {categoryById(t.categoryId).name}{p ? ' · ' + p.name : ''}</span>
                {why && <span className="db-li-sub" style={{ display: 'block' }}>{why}</span>}
              </span>
              <span className="db-num" style={{ fontWeight: 600 }}>{fmtMoney(t.amount)}</span>
              <span style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="db-btn db-btn-sm" onClick={() => pick(t.id)} disabled={busy === t.id}>{busy === t.id ? <Loader2 className="db-spin" /> : <Camera />} Add receipt</button>
                <button type="button" className="db-btn db-btn-sm db-btn-ghost" onClick={() => none(t.id)}>No receipt</button>
              </span>
            </div>
          )
        })}
      </div>
      {list.length > 5 && <button type="button" className="db-linkbtn" style={{ justifySelf: 'start' }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + list.length}</button>}
      <input ref={input} type="file" accept="image/*,application/pdf" hidden onChange={(e) => void got(e.target.files)} />
    </section>
  )
}

// ── Split between properties ────────────────────────────────────

interface SplitRow { propertyId: string; amount: string }

/** Share `total` cents evenly across the rows (leftover cents go to the first ones). */
function evenly(rows: SplitRow[], total: number): SplitRow[] {
  if (!total) return rows.map((r) => ({ ...r, amount: '' }))
  const each = Math.floor(total / rows.length)
  const extra = total - each * rows.length
  return rows.map((r, i) => ({ ...r, amount: centsToInput(each + (i < extra ? 1 : 0)) }))
}

function SplitEditor({ rows, setRows, total, db }: { rows: SplitRow[]; setRows: (r: SplitRow[] | null) => void; total: number; db: DB }) {
  const props = db.properties.filter((p) => !p.archived)
  const sum = rows.reduce((a, r) => a + (parseMoney(r.amount) ?? 0), 0)
  const left = total - sum
  const edit = (i: number, patch: Partial<SplitRow>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const free = props.filter((p) => !rows.some((r) => r.propertyId === p.id))
  return (
    <div className="db-field">
      <span className="db-label">Split between properties</span>
      <div style={{ display: 'grid', gap: 6 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <select className="db-select" style={{ flex: 1, minWidth: 0 }} aria-label={'Property ' + (i + 1)} value={r.propertyId} onChange={(e) => edit(i, { propertyId: e.target.value })}>
              <option value="">Pick a property</option>
              {props.map((p) => <option key={p.id} value={p.id} disabled={p.id !== r.propertyId && rows.some((x) => x.propertyId === p.id)}>{p.name}</option>)}
            </select>
            <input className="db-input db-num" style={{ width: 110 }} inputMode="decimal" placeholder="$0.00" aria-label={'Amount for property ' + (i + 1)} value={r.amount} onChange={(e) => edit(i, { amount: e.target.value })} autoComplete="off" />
            {rows.length > 2 && <button type="button" className="db-btn db-btn-ghost db-btn-icon db-btn-sm" aria-label="Remove this line" onClick={() => setRows(rows.filter((_, k) => k !== i))}><X /></button>}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 6, fontSize: 13 }}>
        {free.length > 0 && <button type="button" className="db-linkbtn" onClick={() => setRows(evenly([...rows, { propertyId: free[0].id, amount: '' }], total))}>Add a property</button>}
        <button type="button" className="db-linkbtn" onClick={() => setRows(evenly(rows, total))}>Split evenly</button>
        <button type="button" className="db-linkbtn" onClick={() => setRows(null)}>Don&rsquo;t split</button>
        {total > 0 && left !== 0 && <span className="db-faint">{left > 0 ? fmtMoney(left) + ' left to give out' : fmtMoney(-left) + ' too much'}</span>}
      </div>
    </div>
  )
}

// ── List row and details ────────────────────────────────────────

const STATUS = {
  entered: { label: 'In the books', cls: 'db-pill-income' },
  attention: { label: 'Needs attention', cls: 'db-pill-brand' },
  kept: { label: 'Kept', cls: 'db-pill-muted' },
} as const

export function FileRow({ item, onOpen }: { item: FileItem; onOpen: () => void }) {
  const line = item.status === 'entered' ? entryLine(item.entries) : item.summary
  return (
    <button type="button" className="db-li" onClick={onOpen}>
      <FileThumb fileId={item.fileId} size={44} />
      <span className="db-li-main">
        <span className="db-li-title" style={{ display: 'block' }}>{item.title}</span>
        <span className="db-li-sub" style={{ display: 'block' }}>{kindLabel(item.kind)} · {fmtDate(item.date, { year: true })}{line ? ' · ' + line : ''}</span>
      </span>
      <span className="db-li-right"><span className={'db-pill ' + STATUS[item.status].cls}>{item.status === 'entered' && <Check style={{ width: 12, height: 12 }} />}{STATUS[item.status].label}</span></span>
    </button>
  )
}

export function FilePreview({ fileId, title }: { fileId: string; title: string }) {
  const v = useFile(fileId)
  if (v.state === 'loading') return <div className="db-skel" style={{ height: 240 }} />
  if (v.state === 'missing') return <div className="db-help">This file isn&rsquo;t on this device and there&rsquo;s no cloud copy yet.</div>
  return (
    <div className="db-fpreview">
      {v.file.type.startsWith('image/') ? <img src={v.url} alt={title} />
        : v.file.type === 'application/pdf' ? <iframe src={v.url} title={title} />
        // Emailed receipts: shown in a locked-down frame (no scripts, no forms, no links out).
        : v.file.type === 'text/html' || v.file.type === 'text/plain' ? <iframe src={v.url} title={title} sandbox="" style={{ background: '#fff' }} />
        : null}
      <a className="db-btn db-btn-sm" href={v.url} download={v.file.name} style={{ justifySelf: 'start' }}><Download /> Save a copy</a>
    </div>
  )
}

function FilePreviewModal({ fileId, title, onClose }: { fileId: string; title: string; onClose: () => void }) {
  return <Modal title={title} onClose={onClose} wide><FilePreview fileId={fileId} title={title} /></Modal>
}

export function FileDetail({ item, db, onClose }: { item: FileItem; db: DB; onClose: () => void }) {
  const { openTx, toast } = useUI()
  const { canAdd } = useFileAccess()
  const doc = item.doc
  const [confirm, setConfirm] = useState(false)
  const r = doc?.read

  const remove = () => {
    if (!doc) return
    const gone = deleteDoc(doc.id)
    onClose()
    if (gone) toast(item.entries.length ? 'Removed from Files. The entry keeps its copy.' : 'Removed', { label: 'Undo', onClick: () => restoreDoc(gone) })
  }

  return (
    <Modal title={item.title} onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 14 }}>
        <FilePreview fileId={item.fileId} title={item.title} />
        {r && (r.summary || r.items.length > 0) && (
          <div className="db-card db-card-pad" style={{ display: 'grid', gap: 6 }}>
            <div className="db-label"><Sparkles size={14} style={{ verticalAlign: -2 }} /> What&rsquo;s on it</div>
            {r.summary && <div>{r.summary}</div>}
            {r.items.length > 0 && <ul className="db-fr-notes" style={{ margin: 0 }}>{r.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            {r.notes.map((x, i) => <div key={i} className="db-help">{x}</div>)}
          </div>
        )}

        {item.entries.length > 0 && (
          <div style={{ display: 'grid', gap: 6 }}>
            <div className="db-label">In the books</div>
            <div className="db-list">
              {item.entries.map((t) => {
                const p = db.properties.find((x) => x.id === t.propertyId)
                return (
                  <button key={t.id} type="button" className="db-li" onClick={() => { onClose(); openTx({ edit: t }) }}>
                    <span className="db-li-main">
                      <span className="db-li-title" style={{ display: 'block' }}>{categoryById(t.categoryId).name}{t.payee ? ' · ' + t.payee : ''}</span>
                      <span className="db-li-sub" style={{ display: 'block' }}>{fmtDate(t.date, { year: true })}{p ? ' · ' + p.name : ''}{t.memo ? ' · ' + t.memo : ''}</span>
                    </span>
                    <span className="db-li-right db-num">{t.kind === 'income' ? '+' : '−'}{fmtMoney(t.amount)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {item.issue && <div className="db-help">A photo on the repair &ldquo;{item.issue.title}&rdquo;.</div>}

        {doc && canAdd && (
          <div className="db-grid2">
            <div className="db-field">
              <label className="db-label" htmlFor="fdk">Kind</label>
              <select id="fdk" className="db-select" value={doc.kind} onChange={(e) => updateDoc(doc.id, { kind: e.target.value as DocKind })}>
                {DOC_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </div>
            <div className="db-field">
              <label className="db-label" htmlFor="fdp">Property</label>
              <select id="fdp" className="db-select" value={doc.propertyId ?? ''} onChange={(e) => updateDoc(doc.id, { propertyId: e.target.value || undefined, unitId: undefined })}>
                <option value="">All properties</option>
                {db.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>
        )}
        {!doc && <div className="db-help">This file is attached {item.issue ? 'to a repair' : 'to an entry'}. Open {item.issue ? 'the repair' : 'the entry'} to change or remove it.</div>}

        {doc && canAdd && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {item.status === 'kept' && <button type="button" className="db-btn" onClick={() => { updateDoc(doc.id, { noEntry: undefined }); onClose() }}>Put it in the books instead</button>}
            {!confirm
              ? <button type="button" className="db-btn db-btn-ghost" onClick={() => setConfirm(true)}><Trash2 /> Remove from Files</button>
              : <button type="button" className="db-btn db-btn-danger" onClick={remove}>Yes, remove it</button>}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** A property's files, on its page. */
export function PropertyFiles({ propertyId, db }: { propertyId: string; db: DB }) {
  const items = useMemo(() => fileItems(db).filter((i) => i.propertyId === propertyId), [db, propertyId])
  const [open, setOpen] = useState<string | null>(null)
  const waiting = items.filter((i) => i.status === 'attention').length
  const openItem = items.find((i) => i.key === open)
  return (
    <div className="db-card db-card-pad" style={{ minWidth: 0, display: 'grid', gap: 10, alignContent: 'start' }}>
      <div className="db-card-head" style={{ marginBottom: 0 }}>
        <h2 className="db-h2">Files</h2>
        <Link href={'/propman/files?property=' + propertyId} className="db-btn db-btn-ghost db-btn-sm">{items.length ? 'All ' + items.length : 'Open Files'}</Link>
      </div>
      {waiting > 0 && <Link href="/propman/files" className="db-pill db-pill-brand" style={{ justifySelf: 'start' }}>{waiting} need{waiting === 1 ? 's' : ''} attention</Link>}
      {items.length === 0
        ? <div className="db-faint">No receipts or documents yet. Leases, insurance and closing papers belong here too.</div>
        : <div className="db-list" style={{ border: 0 }}>{items.slice(0, 5).map((i) => <FileRow key={i.key} item={i} onOpen={() => setOpen(i.key)} />)}</div>}
      <AddFiles propertyId={propertyId} compact />
      {openItem && <FileDetail item={openItem} db={db} onClose={() => setOpen(null)} />}
    </div>
  )
}
