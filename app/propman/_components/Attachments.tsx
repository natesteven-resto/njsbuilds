'use client'
/* eslint-disable @next/next/no-img-element -- on-device blob: URLs, nothing for next/image to optimize */

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, FileText, ImageOff, Loader2, Paperclip, Trash2, X } from 'lucide-react'
import { fmtSize, saveFile, useFile } from '../_lib/files'

/**
 * Thumbnails of attached receipts / photos with an Add button and a full-screen viewer.
 * `ids` are file ids; `onChange` gets the new list (the caller saves it on the record).
 */
export function Attachments({ ids, onChange, addLabel = 'Attach receipt', empty }: { ids: string[]; onChange: (ids: string[]) => void; addLabel?: string; empty?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<number | null>(null)

  const add = async (list: FileList | null) => {
    if (!list?.length) return
    const files = [...list]
    setError('')
    setBusy(files.length)
    const added: string[] = []
    const errors: string[] = []
    for (const f of files) {
      const r = await saveFile(f)
      if (r.ok) added.push(r.id)
      else errors.push(r.error)
      setBusy((n) => n - 1)
    }
    if (added.length) onChange([...ids, ...added])
    if (errors.length) setError(errors.join(' '))
    if (input.current) input.current.value = ''
  }

  const remove = (id: string) => {
    const next = ids.filter((x) => x !== id)
    onChange(next)
    setOpen((o) => (o === null || next.length === 0 ? null : Math.min(o, next.length - 1)))
  }

  return (
    <div>
      <div className="db-files">
        {ids.map((id, i) => <Thumb key={id} id={id} onOpen={() => setOpen(i)} />)}
        {Array.from({ length: busy }, (_, i) => <span key={'b' + i} className="db-file db-file-busy" aria-label="Saving"><Loader2 className="db-spin" /></span>)}
        <button type="button" className="db-file db-file-add" onClick={() => input.current?.click()}>
          <Paperclip /><span>{addLabel}</span>
        </button>
      </div>
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void add(e.target.files)} />
      {ids.length === 0 && empty ? <div className="db-help" style={{ marginTop: 6 }}>{empty}</div> : null}
      {error && <div className="db-error" role="alert" style={{ marginTop: 8 }}>{error}</div>}
      {open !== null && ids[open] && (
        <Viewer ids={ids} index={open} onIndex={setOpen} onClose={() => setOpen(null)} onRemove={remove} />
      )}
    </div>
  )
}

function Thumb({ id, onOpen }: { id: string; onOpen: () => void }) {
  const v = useFile(id)
  if (v.state === 'loading') return <span className="db-file db-file-busy" />
  if (v.state === 'missing') {
    return <button type="button" className="db-file db-file-doc" onClick={onOpen} title="Not on this device"><ImageOff /><span>Not here</span></button>
  }
  if (v.file.type.startsWith('image/')) {
    return <button type="button" className="db-file" onClick={onOpen} aria-label={'Open ' + v.file.name}><img src={v.url} alt="" /></button>
  }
  return <button type="button" className="db-file db-file-doc" onClick={onOpen} aria-label={'Open ' + v.file.name}><FileText /><span>{v.file.name}</span></button>
}

function Viewer({ ids, index, onIndex, onClose, onRemove }: { ids: string[]; index: number; onIndex: (i: number) => void; onClose: () => void; onRemove: (id: string) => void }) {
  const id = ids[index]
  const v = useFile(id)
  const [confirm, setConfirm] = useState(false)
  const many = ids.length > 1
  const go = (d: number) => { setConfirm(false); onIndex((index + d + ids.length) % ids.length) }

  useEffect(() => {
    // Capture first so Escape closes only the viewer, not the form behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() }
      else if (many && e.key === 'ArrowRight') go(1)
      else if (many && e.key === 'ArrowLeft') go(-1)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  const name = v.state === 'ready' ? v.file.name : 'File'
  return (
    <div className="db-viewer" role="dialog" aria-modal="true" aria-label={name} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="db-viewer-bar">
        <span className="db-viewer-name">
          {name}
          {v.state === 'ready' && <small> &middot; {fmtSize(v.file.size)}{many ? ' · ' + (index + 1) + ' of ' + ids.length : ''}</small>}
        </span>
        {v.state === 'ready' && <a className="db-btn db-btn-sm" href={v.url} download={v.file.name}><Download /> Save</a>}
        {!confirm
          ? <button type="button" className="db-btn db-btn-sm" onClick={() => setConfirm(true)}><Trash2 /> Remove</button>
          : <button type="button" className="db-btn db-btn-sm db-btn-danger" onClick={() => { setConfirm(false); onRemove(id) }}>Yes, remove</button>}
        <button type="button" className="db-btn db-btn-sm db-btn-icon" onClick={onClose} aria-label="Close"><X /></button>
      </div>
      <div className="db-viewer-body" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
        {many && <button type="button" className="db-viewer-nav" style={{ left: 8 }} onClick={() => go(-1)} aria-label="Previous"><ChevronLeft /></button>}
        {v.state === 'loading' && <Loader2 className="db-spin" />}
        {v.state === 'missing' && (
          <div className="db-viewer-msg">This file isn’t on this device and there’s no cloud copy. It was added on another phone or computer before you signed in there, or this browser’s data was cleared.</div>
        )}
        {v.state === 'ready' && (v.file.type.startsWith('image/')
          ? <img src={v.url} alt={name} />
          : v.file.type === 'application/pdf'
            ? <iframe src={v.url} title={name} />
            : <div className="db-viewer-msg">No preview. Use Save to open it.</div>)}
        {many && <button type="button" className="db-viewer-nav" style={{ right: 8 }} onClick={() => go(1)} aria-label="Next"><ChevronRight /></button>}
      </div>
    </div>
  )
}
