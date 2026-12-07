'use client'

// Receipts and photos in the cloud, so a picture taken on your phone opens on your computer.
// Files go to the private `propman` storage bucket at <book id>/<file id>/<file name>; only the
// signed-in owner of those books can read or write them (storage policy in supabase-schema.sql).
// The device copy in IndexedDB stays the working copy; this just mirrors it.

import type { SupabaseClient } from '@supabase/supabase-js'
import { allFiles, setRemoteFiles, uploadFile, type StoredFile } from './files'
import { getDB, usedFileIds } from './store'

const BUCKET = 'propman'
const safe = (name: string) => (name.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim() || 'file').slice(0, 120)

export function startFileSync(sb: SupabaseClient, bookId: string) {
  setRemoteFiles({
    async upload(f: StoredFile) {
      // Read the bytes first: Safari can lose the link to a Blob kept in IndexedDB, and this surfaces that clearly.
      let body: ArrayBuffer
      try { body = await f.blob.arrayBuffer() } catch { return 'This browser can’t read its saved copy of ' + f.name + '. Add the file again.' }
      const { error } = await sb.storage.from(BUCKET).upload(bookId + '/' + f.id + '/' + safe(f.name), body, { contentType: f.type || 'application/octet-stream', upsert: true })
      return error ? error.message || 'Upload failed' : true
    },
    async download(id: string) {
      const { data: list, error } = await sb.storage.from(BUCKET).list(bookId + '/' + id, { limit: 1 })
      if (error || !list?.length) return undefined
      const name = list[0].name
      const { data: blob, error: e2 } = await sb.storage.from(BUCKET).download(bookId + '/' + id + '/' + name)
      if (e2 || !blob) return undefined
      return { id, name, type: blob.type || (/\.pdf$/i.test(name) ? 'application/pdf' : 'image/jpeg'), size: blob.size, createdAt: Date.now(), blob }
    },
  })
  // Copy up anything saved before signing in or while offline. Only files the books still use.
  void (async () => {
    const used = usedFileIds(getDB())
    for (const f of await allFiles()) if (!f.uploaded && used.has(f.id)) await uploadFile(f)
  })()
}

export function stopFileSync() {
  setRemoteFiles(null)
}
