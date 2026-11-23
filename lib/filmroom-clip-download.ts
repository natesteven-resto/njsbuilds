'use client'
import { Zip, ZipPassThrough } from 'fflate'
import { clipExportFilename, clipRangeError, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_CLIPS, MAX_CLIP_BYTES, safeExportName, type DownloadableClip } from './filmroom-clip-export'

export type ClipDownloadProgress = { completed: number; total: number; title: string; phase: 'preparing' | 'downloading' | 'packing' }
export type ClipDownloadOptions = {
  archiveName: string
  archive?: boolean
  signal?: AbortSignal
  onProgress?: (progress: ClipDownloadProgress) => void
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = name; anchor.style.display = 'none'
  document.body.appendChild(anchor)
  try { anchor.click() } finally {
    anchor.remove()
    // Safari may consume the Blob after the click handler returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}
function abortError(error: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (error instanceof Error && error.name === 'AbortError')
}

/** Snapshot the selection; fetch one saved clip at a time. Only a complete,
 * validated MP4 or ZIP is offered to the browser, never a partial batch.
 */
export async function downloadClips(selection: DownloadableClip[], options: ClipDownloadOptions): Promise<void> {
  const clips = selection.map(c => ({ ...c }))
  if (!clips.length) throw new Error('Mark a clip as a highlight first.')
  if (clips.length > MAX_ARCHIVE_CLIPS) throw new Error('Download up to 100 clips at a time. Download larger collections in smaller groups.')
  for (const clip of clips) {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clip.id)) throw new Error('A saved clip is invalid. Reload Film Room and try again.')
    const invalid = clipRangeError(clip.start_time_ms, clip.end_time_ms)
    if (invalid) throw new Error(clip.title + ': ' + invalid)
  }
  options.signal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  options.signal?.addEventListener('abort', cancel, { once: true })
  if (options.signal?.aborted) cancel()
  const archive = options.archive === true || clips.length > 1
  const parts: BlobPart[] = []
  let bytes = 0, completed = 0, zipError: Error | undefined, zipFinished = false
  const limit = archive ? MAX_ARCHIVE_BYTES : MAX_CLIP_BYTES
  const append = (chunk: Uint8Array) => {
    if (bytes + chunk.byteLength > limit) throw new Error(archive
      ? 'These highlights exceed the 256 MB ZIP limit. Download clips individually or unstar some and download a smaller batch.'
      : 'This clip is too large to download. Shorten it and try again.')
    // BlobPart must own its ArrayBuffer rather than retain a larger reader buffer.
    parts.push(chunk.slice().buffer); bytes += chunk.byteLength
  }
  const zip = archive ? new Zip((error, chunk, final) => {
    if (error) { zipError = error; controller.abort(); return }
    try { append(chunk); if (final) zipFinished = true }
    catch (e) { zipError = e instanceof Error ? e : new Error('Could not create the ZIP.'); controller.abort() }
  }) : undefined
  const update = (title: string, phase: ClipDownloadProgress['phase']) => options.onProgress?.({ completed, total: clips.length, title, phase })
  let activeTitle = ''
  try {
    for (const [index, clip] of clips.entries()) {
      controller.signal.throwIfAborted()
      activeTitle = clip.title
      update(clip.title, 'preparing')
      const response = await fetch('/api/filmroom/clips/' + encodeURIComponent(clip.id) + '/download', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      })
      if (!response.ok) {
        if (response.status === 401) throw new Error('Your session expired. Sign in again, then retry the download.')
        const body = await response.json().catch(() => null)
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not download this clip. Please try again.')
      }
      const mediaType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
      if (mediaType !== 'video/mp4' || !response.body) throw new Error('The server did not return a playable clip. Please try again.')
      const startHeader = response.headers.get('x-clip-start-ms')
      const endHeader = response.headers.get('x-clip-end-ms')
      if (response.headers.get('x-clip-id') !== clip.id || !/^\d+$/.test(startHeader ?? '') || !/^\d+$/.test(endHeader ?? '') || Number(startHeader) !== clip.start_time_ms || Number(endHeader) !== clip.end_time_ms) {
        throw new Error('This clip changed while it was downloading. Reload Film Room and try again.')
      }
      const lengthHeader = response.headers.get('content-length')
      const expected = lengthHeader === null ? null : Number(lengthHeader)
      if (expected !== null && (!Number.isSafeInteger(expected) || expected <= 0 || expected > MAX_CLIP_BYTES)) throw new Error('The clip has an invalid or oversized download. Shorten it and try again.')
      if (expected !== null && bytes + expected > limit) throw new Error('These highlights exceed the 256 MB ZIP limit. Download clips individually or choose a smaller batch.')
      const entry = zip ? new ZipPassThrough(String(index + 1).padStart(3, '0') + '-' + clipExportFilename(clip)) : undefined
      if (zip && entry) zip.add(entry)
      if (zipError) throw zipError
      const reader = response.body.getReader()
      let received = 0
      const signature: number[] = []
      update(clip.title, 'downloading')
      try {
        for (;;) {
          controller.signal.throwIfAborted()
          const next = await reader.read()
          if (next.done) break
          received += next.value.byteLength
          if (received > MAX_CLIP_BYTES || (expected !== null && received > expected)) throw new Error('The clip download was larger than expected. Please try again.')
          for (const byte of next.value.subarray(0, Math.max(0, 8 - signature.length))) signature.push(byte)
          if (entry) entry.push(next.value, false)
          else append(next.value)
          if (zipError) throw zipError
        }
        controller.signal.throwIfAborted()
        if (received < 1024 || (expected !== null && received !== expected) || String.fromCharCode(...signature.slice(4, 8)) !== 'ftyp') {
          throw new Error('The clip download was incomplete. Check your connection and try again.')
        }
        if (entry) entry.push(new Uint8Array(0), true)
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
      if (zipError) throw zipError
      completed += 1
      update(clip.title, 'downloading')
    }
    controller.signal.throwIfAborted()
    if (zip) {
      update('', 'packing'); zip.end()
      if (zipError) throw zipError
      if (!zipFinished) throw new Error('The ZIP could not be completed. Please try again.')
    }
    controller.signal.throwIfAborted()
    const name = archive ? safeExportName(options.archiveName.replace(/\.zip$/i, '')) + '.zip' : clipExportFilename(clips[0])
    saveBlob(new Blob(parts, { type: archive ? 'application/zip' : 'video/mp4' }), name)
  } catch (error) {
    controller.abort(); zip?.terminate()
    if (zipError) throw zipError
    if (abortError(error, options.signal)) throw new DOMException('Download cancelled.', 'AbortError')
    const message = error instanceof Error ? error.message : 'Download failed. Please try again.'
    throw new Error((activeTitle ? activeTitle + ': ' : '') + message + (archive ? ' No ZIP was saved.' : ''))
  } finally {
    options.signal?.removeEventListener('abort', cancel)
    parts.length = 0
  }
}
