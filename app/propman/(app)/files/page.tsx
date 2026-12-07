'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { FolderOpen, Search } from 'lucide-react'
import { EmptyState } from '../../_components/EmptyState'
import { AddFiles, FileDetail, FileReview, FileRow, InboxCard, kindLabel, MissingReceipts, UploadWaiting } from '../../_components/Files'
import { filesNeedUpdate, useCloudStatus } from '../../_lib/cloud'
import { fileItems, type FileItem } from '../../_lib/docs'
import { useDB, useHydrated } from '../../_lib/store'
import { DOC_KINDS, type DocKind } from '../../_lib/types'

type Show = 'all' | 'entered' | 'kept'

export default function FilesPage() {
  const db = useDB()
  const hydrated = useHydrated()
  const cloud = useCloudStatus()
  // /propman/files?property=… from a property page.
  const [property, setProperty] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('property') ?? ''))
  const [year, setYear] = useState('')
  const [kind, setKind] = useState<DocKind | ''>('')
  const [show, setShow] = useState<Show>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const items = useMemo(() => fileItems(db), [db])
  const attention = useMemo(() => items.flatMap((i) => (i.status === 'attention' && i.doc ? [i.doc] : [])).sort((a, b) => b.createdAt - a.createdAt), [items])
  const years = useMemo(() => [...new Set(items.map((i) => i.date.slice(0, 4)))].filter(Boolean).sort().reverse(), [items])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return items.filter((i) => i.status !== 'attention'
      && (!property || (property === 'none' ? !i.propertyId : i.propertyId === property))
      && (!year || i.date.startsWith(year))
      && (!kind || i.kind === kind)
      && (show === 'all' || i.status === show)
      && (!needle || [i.title, i.summary, i.doc?.name, i.doc?.read?.items.join(' '), ...i.entries.map((t) => t.payee + ' ' + t.memo)].join(' ').toLowerCase().includes(needle)))
  }, [items, property, year, kind, show, q])

  const groups: { id: string; name: string; color?: string; items: FileItem[] }[] = []
  for (const p of db.properties) {
    const list = shown.filter((i) => i.propertyId === p.id)
    if (list.length) groups.push({ id: p.id, name: p.name, color: p.color, items: list })
  }
  const loose = shown.filter((i) => !i.propertyId || !db.properties.some((p) => p.id === i.propertyId))
  if (loose.length) groups.push({ id: 'none', name: 'All properties', items: loose })

  if (!hydrated) return <div className="db-skel" style={{ height: 300 }} />
  if (db.properties.length === 0) return <EmptyState />

  const openItem = items.find((i) => i.key === open)
  const counts = { entered: items.filter((i) => i.status === 'entered').length, kept: items.filter((i) => i.status === 'kept').length }

  return (
    <div className="db-page" style={{ gap: 16 }}>
      <div className="db-head">
        <div>
          <h1 className="db-h1 db-display">Files</h1>
          <div className="db-sub">Receipts, bills, leases and tax forms, kept by property. Each one shows whether it&rsquo;s in the books.</div>
        </div>
      </div>

      {cloud.role === 'owner' && filesNeedUpdate() && (
        <div className="db-note">Files are saved on this device for now. Your account needs a one-time update to keep the list in the cloud too; nothing you add here is lost.</div>
      )}

      <AddFiles />
      <UploadWaiting db={db} />
      <InboxCard />

      {attention.length > 0 && (
        <section style={{ display: 'grid', gap: 10 }}>
          <h2 className="db-h2">Needs attention <span className="db-count" style={{ marginLeft: 6 }}>{attention.length}</span></h2>
          <div className="db-help" style={{ marginTop: -4 }}>Say which property and what it was for, and it goes in the books with the file attached.</div>
          {attention.map((d) => <FileReview key={d.id} doc={d} db={db} />)}
        </section>
      )}

      <MissingReceipts db={db} />

      <section style={{ display: 'grid', gap: 10 }}>
        <h2 className="db-h2">All files</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="db-seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={show === 'all'} onClick={() => setShow('all')}>All</button>
            <button type="button" aria-pressed={show === 'entered'} onClick={() => setShow('entered')}>In the books ({counts.entered})</button>
            <button type="button" aria-pressed={show === 'kept'} onClick={() => setShow('kept')}>Kept ({counts.kept})</button>
          </div>
          <select className="db-select" style={{ width: 'auto' }} value={property} onChange={(e) => setProperty(e.target.value)} aria-label="Property">
            <option value="">Every property</option>
            {db.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="none">All properties (not one)</option>
          </select>
          <select className="db-select" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
            <option value="">Every year</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select className="db-select" style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value as DocKind | '')} aria-label="Kind">
            <option value="">Every kind</option>
            {DOC_KINDS.map((k) => <option key={k.id} value={k.id}>{kindLabel(k.id)}</option>)}
          </select>
          <div style={{ position: 'relative', flex: '1 1 180px' }}>
            <Search size={16} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--db-faint)' }} />
            <input className="db-input" style={{ paddingLeft: 32 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search files" />
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="db-card db-card-pad db-faint" style={{ textAlign: 'center', display: 'grid', gap: 6, justifyItems: 'center' }}>
            <FolderOpen />
            {items.length ? 'No files match.' : 'No files yet. Add a receipt above, or attach one to any entry.'}
          </div>
        ) : groups.map((g) => (
          <div key={g.id} className="db-list">
            <div className="db-file-group">
              {g.color && <span className="db-dot" style={{ background: g.color }} />}
              {g.id === 'none' ? g.name : <Link href={'/propman/properties/' + g.id} style={{ color: 'inherit' }}>{g.name}</Link>}
              <span className="db-faint" style={{ fontWeight: 500 }}>&middot; {g.items.length}</span>
            </div>
            {g.items.map((i) => <FileRow key={i.key} item={i} onOpen={() => setOpen(i.key)} />)}
          </div>
        ))}
        <div className="db-help">At tax time, <Link href="/propman/reports/tax">Reports &rarr; Tax packet</Link> downloads every file for the year, sorted by property, with the spreadsheets your preparer needs.</div>
      </section>

      {openItem && <FileDetail item={openItem} db={db} onClose={() => setOpen(null)} />}
    </div>
  )
}
