// Receipts and photos, kept on this device (IndexedDB — far roomier than localStorage).
// Records only hold file ids; the bytes live here. Photos are shrunk before saving so a
// phone picture is ~200–400 KB instead of 4 MB.

'use client'

import { useEffect, useState } from 'react'

export interface StoredFile {
  id: string
  name: string
  type: string
  size: number
  createdAt: number
  blob: Blob
  /** True once a copy is in the cloud (signed-in landlords), so other devices can open it. */
  uploaded?: boolean
}

// ── Cloud copy (set up by filesync.ts when signed in; files.ts stays free of Supabase) ──
export interface RemoteFiles {
  /** true, or why it failed. */
  upload: (f: StoredFile) => Promise<true | string>
  download: (id: string) => Promise<StoredFile | undefined>
}
let remote: RemoteFiles | null = null
export function setRemoteFiles(r: RemoteFiles | null) { remote = r }
export const canUpload = () => !!remote

/** Copy a file to the cloud and remember that it's there. Returns why it failed, if it did. */
export async function uploadFile(f: StoredFile): Promise<string | null> {
  if (!remote || f.uploaded) return null
  let res: true | string
  try { res = await remote.upload(f) } catch (e) { res = (e as Error)?.message || 'Upload failed' }
  if (res !== true) { console.warn('[propman] upload failed', f.id, res); return res }
  await run('readwrite', (s) => s.put({ ...f, uploaded: true })).catch(() => {})
  return null
}

/** Files the books use that are only on this device (never reached the account). */
export async function waitingUploads(used: Set<string>): Promise<StoredFile[]> {
  return (await allFiles()).filter((f) => !f.uploaded && used.has(f.id))
}

const DB_NAME = 'njs-propman-files'
const STORE = 'files'
/** Largest file kept as-is (PDFs, or images we can't shrink). */
export const MAX_BYTES = 15 * 1024 * 1024
const MAX_SIDE = 1800

let opening: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => { opening = null; reject(req.error) }
  })
  return opening
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = fn(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(req.result)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  }))
}

const newId = () => 'f_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

/** Shrink a photo to at most MAX_SIDE px on its long side, as JPEG. Returns the original when it can't. */
async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || typeof createImageBitmap !== 'function') return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82))
    return out && out.size < file.size ? out : file
  } catch {
    return file
  }
}

/** Save a picked file. Images are shrunk; anything else must be an image or PDF under MAX_BYTES. */
export async function saveFile(file: File, opts: { allowText?: boolean } = {}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const isImage = file.type.startsWith('image/')
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  // Emailed receipts with no attachment arrive as the email itself (HTML or plain text).
  const isText = !!opts.allowText && (file.type === 'text/html' || file.type === 'text/plain')
  if (!isImage && !isPdf && !isText) return { ok: false, error: file.name + ' isn’t a photo or PDF.' }
  const blob = isImage ? await shrink(file) : file
  if (blob.size > MAX_BYTES) return { ok: false, error: file.name + ' is too big (over 15 MB).' }
  const rec: StoredFile = {
    id: newId(),
    name: blob === file ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg',
    type: blob.type || (isPdf ? 'application/pdf' : file.type),
    size: blob.size, createdAt: Date.now(), blob,
  }
  try {
    await run('readwrite', (s) => s.put(rec))
    void uploadFile(rec)
    return { ok: true, id: rec.id }
  } catch {
    return { ok: false, error: 'Couldn’t save ' + file.name + '. This device may be out of space.' }
  }
}

export async function getFile(id: string): Promise<StoredFile | undefined> {
  let f: StoredFile | undefined
  try { f = await run('readonly', (s) => s.get(id) as IDBRequest<StoredFile | undefined>) } catch { f = undefined }
  if (f || !remote) return f
  // Not on this device: fetch the cloud copy and keep it here.
  const got = await remote.download(id).catch(() => undefined)
  if (got) await run('readwrite', (s) => s.put({ ...got, uploaded: true })).catch(() => {})
  return got
}

export async function allFiles(): Promise<StoredFile[]> {
  try { return await run('readonly', (s) => s.getAll() as IDBRequest<StoredFile[]>) } catch { return [] }
}

export async function putFiles(files: StoredFile[]): Promise<void> {
  for (const f of files) await run('readwrite', (s) => s.put(f))
}

export async function deleteFiles(ids: string[]): Promise<void> {
  for (const id of ids) await run('readwrite', (s) => s.delete(id)).catch(() => {})
}

export async function clearFiles(): Promise<void> {
  await run('readwrite', (s) => s.clear()).catch(() => {})
}

// ── Hooks ───────────────────────────────────────────────────────

export type FileView = { state: 'loading' } | { state: 'missing' } | { state: 'ready'; file: StoredFile; url: string }

/** A file and a temporary URL to show it. 'missing' = not on this device (another device, or cleared). */
export function useFile(id: string): FileView {
  const [view, setView] = useState<FileView>({ state: 'loading' })
  useEffect(() => {
    let url = ''
    let live = true
    void getFile(id).then((file) => {
      if (!live) return
      if (!file) { setView({ state: 'missing' }); return }
      url = URL.createObjectURL(file.blob)
      setView({ state: 'ready', file, url })
    })
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [id])
  return view
}

// ── Backup ──────────────────────────────────────────────────────

export interface BackupFile { id: string; name: string; type: string; createdAt: number; data: string }

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

export async function filesForBackup(ids: Set<string>): Promise<BackupFile[]> {
  const out: BackupFile[] = []
  for (const f of await allFiles()) if (ids.has(f.id)) out.push({ id: f.id, name: f.name, type: f.type, createdAt: f.createdAt, data: await toBase64(f.blob) })
  return out
}

export async function restoreBackupFiles(files: BackupFile[]): Promise<number> {
  const recs: StoredFile[] = files.map((f) => {
    const bin = atob(f.data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const blob = new Blob([bytes], { type: f.type })
    return { id: f.id, name: f.name, type: f.type, size: blob.size, createdAt: f.createdAt, blob }
  })
  await putFiles(recs)
  return recs.length
}

export const fmtSize = (n: number) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB')
