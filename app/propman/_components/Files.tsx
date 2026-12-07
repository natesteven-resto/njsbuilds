'use client'
/* eslint-disable @next/next/no-img-element -- on-device blob: URLs, nothing for next/image to optimize */

// Files: the inbox card for a file that needs a few words, the list row, the detail sheet, and the add button.

import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { Camera, Check, Download, FileText, ImageOff, Link2, Loader2, Sparkles, Trash2, Upload } from 'lucide-react'
import { CATEGORIES, categoryById } from '../_lib/categories'
import { useCloudStatus } from '../_lib/cloud'
import { fmtDate, today } from '../_lib/dates'
import { addFiles, readDoc, useReadState } from '../_lib/docintake'
import { attentionReason, entryLine, fileItems, KEEP_KINDS, matchesFor, type FileItem } from '../_lib/docs'
import { useFile } from '../_lib/files'
import { centsToInput, fmtMoney, parseMoney } from '../_lib/money'
import { deleteDoc, enterDoc, restoreDoc, unenterDoc, updateDoc, useDB } from '../_lib/store'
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

  const add = () => {
    setError('')
    if (!propertyId) { setError('Pick the property it’s for.'); return }
    if (!categoryId) { setError('Pick what it was for.'); return }
    const cents = parseMoney(amount)
    if (!cents || cents <= 0) { setError('Enter the amount.'); return }
    if (!date) { setError('Enter the date.'); return }
    const before = doc
    const tx = enterDoc(doc.id, { propertyId, unitId: unitId || undefined }, {
      add: { kind: choice as TxKind, propertyId, unitId: unitId || undefined, categoryId, amount: cents, date, payee: payee.trim(), memo: memo.trim(), account },
    })
    if (tx) toast('In the books: ' + categoryById(categoryId).name + ' at ' + (prop?.name ?? 'the property'), { label: 'Undo', onClick: () => unenterDoc(before, tx, true) })
  }

  const attach = (txId: string) => {
    const t = db.transactions.find((x) => x.id === txId)
    if (!t) return
    const before = doc
    enterDoc(doc.id, { propertyId: t.propertyId, unitId: t.unitId }, { attachTo: t.id })
    toast('Receipt attached to the ' + fmtDate(t.date) + ' entry', { label: 'Undo', onClick: () => unenterDoc(before, t, false) })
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
                <button type="button" className="db-btn db-btn-sm db-btn-primary" onClick={() => attach(t.id)}><Check /> Attach</button>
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
      </div>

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
      {v.file.type.startsWith('image/') ? <img src={v.url} alt={title} /> : v.file.type === 'application/pdf' ? <iframe src={v.url} title={title} /> : null}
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
