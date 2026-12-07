'use client'

// Adding files to Files: save them on this device (and the cloud copy), list them, and when signed in
// have the reader look at each one so it arrives already filled in.

import { useSyncExternalStore } from 'react'
import { today } from './dates'
import { getFile, saveFile } from './files'
import { readDocFile } from './pmreport'
import { addDocs, getDB, updateDoc } from './store'
import type { Doc, DocRead } from './types'

// ── Which files the reader is looking at right now (and what went wrong) ──
const reading = new Set<string>()
const failed = new Map<string, string>()
const listeners = new Set<() => void>()
let version = 0
const emit = () => { version++; for (const l of listeners) l() }

export function useReadState(): { reading: (id: string) => boolean; error: (id: string) => string | undefined } {
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => version, () => 0)
  return { reading: (id) => reading.has(id), error: (id) => failed.get(id) }
}

let queue: Promise<void> = Promise.resolve()

/** Have the reader look at a file and fill in what it found. Runs one at a time. */
export function readDoc(docId: string): Promise<void> {
  reading.add(docId)
  failed.delete(docId)
  emit()
  queue = queue.then(async () => {
    try {
      const doc = getDB().docs.find((d) => d.id === docId)
      const file = doc && await getFile(doc.fileId)
      if (!doc || !file) { failed.set(docId, 'The file isn’t on this device.'); return }
      const res = await readDocFile(file.blob, file.name, getDB(), today())
      if ('error' in res) { failed.set(docId, res.error); return }
      const r = res.result
      const read: DocRead = {
        vendor: r.vendor.trim(), date: /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '',
        total: r.total != null && r.total > 0 ? Math.round(r.total * 100) : undefined,
        summary: r.summary.trim(), items: r.items, direction: r.direction, categoryId: r.categoryId || undefined,
        confidence: r.confidence, why: r.why || undefined, addressSeen: r.addressSeen || undefined, notes: r.notes,
      }
      const cur = getDB().docs.find((d) => d.id === docId)
      if (!cur) return
      const used = getDB().transactions.some((t) => t.files?.includes(cur.fileId))
      const patch: Partial<Doc> = { read }
      // Don't undo what the owner already decided while it was reading.
      if (!used && !cur.noEntry) {
        patch.kind = r.kind
        if (!cur.propertyId && r.propertyId) patch.propertyId = r.propertyId
        // Leases, policies, tax forms and statements are kept, not entered.
        if (r.direction === 'none') patch.noEntry = true
      }
      updateDoc(docId, patch)
    } catch {
      failed.set(docId, 'Something went wrong reading it.')
    } finally {
      reading.delete(docId)
      emit()
    }
  })
  return queue
}

/** Save picked files and list them in Files. Returns the new docs and any errors. */
export async function addFiles(list: FileList | File[], opts: { propertyId?: string; read: boolean }): Promise<{ docs: Doc[]; errors: string[] }> {
  const files = [...list]
  const errors: string[] = []
  const rows: Omit<Doc, 'id' | 'createdAt'>[] = []
  for (const f of files) {
    const r = await saveFile(f)
    if (!r.ok) { errors.push(r.error); continue }
    rows.push({ fileId: r.id, name: f.name, kind: f.type.startsWith('image/') ? 'receipt' : 'other', propertyId: opts.propertyId, addedOn: today() })
  }
  const docs = rows.length ? addDocs(rows) : []
  if (opts.read) for (const d of docs) void readDoc(d.id)
  return { docs, errors }
}
