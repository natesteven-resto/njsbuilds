/** Server-only bounded encoder. Never runs user input through a shell. */
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_CLIP_BYTES, clipRangeError } from './filmroom-clip-export'
const ffmpegPath = process.env.FFMPEG_BIN || (process.platform === 'linux' ? join(process.cwd(), 'vendor/filmroom-ffmpeg/ffmpeg') : null)

export class ClipExportError extends Error {
  constructor(message: string, public status = 422) { super(message); this.name = 'ClipExportError' }
}
const activeOwners = new Set<string>()
export function acquireExportSlot(owner: string): () => void {
  if (activeOwners.has(owner)) throw new ClipExportError('A clip is already being prepared. Wait for it to finish, then retry.', 429)
  if (activeOwners.size >= 2) throw new ClipExportError('Clip downloads are busy. Please try again in a moment.', 503)
  activeOwners.add(owner)
  let released = false
  return () => { if (!released) { released = true; activeOwners.delete(owner) } }
}

/** Accurate input seek + re-encoding discards the pre-roll before a non-keyframe IN.
 * The input demuxer/protocol allowlists prevent playlist-based SSRF/file reads.
 */
export function clipEncoderArgs(input: string, output: string, startMs: number, endMs: number): string[] {
  const invalid = clipRangeError(startMs, endMs)
  if (invalid) throw new ClipExportError(invalid, 400)
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-xerror',
    '-max_alloc', '268435456', '-threads', '2', '-filter_threads', '1',
    '-protocol_whitelist', 'https,tls,tcp', '-format_whitelist', 'mov,matroska,webm,avi,mpegts',
    '-rw_timeout', '20000000', '-tls_verify', '1', '-ss', (startMs / 1000).toFixed(3), '-accurate_seek', '-i', input,
    '-t', ((endMs - startMs) / 1000).toFixed(3), '-map', '0:v:0', '-map', '0:a:0?',
    '-map_metadata', '-1', '-map_chapters', '-1', '-sn', '-dn',
    '-vf', "scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-maxrate', '5M', '-bufsize', '10M',
    '-pix_fmt', 'yuv420p', '-r', '30', '-threads', '2', '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart', '-fs', String(MAX_CLIP_BYTES), '-progress', 'pipe:1', '-nostats', output]
}

async function encode(args: string[], signal?: AbortSignal): Promise<{ frames: number; durationMs: number }> {
  signal?.throwIfAborted()
  const binary = ffmpegPath
  if (!binary) throw new ClipExportError('Clip downloads are not configured on this server.', 503)
  return new Promise((resolve, reject) => {
    // stderr can include signed input URLs. Do not return or log it.
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    let failure: Error | undefined, pending = '', frames = 0, durationMs = 0
    const stop = (error: Error) => { failure ??= error; child.kill('SIGKILL') }
    const abort = () => stop(new DOMException('Download cancelled.', 'AbortError'))
    const timer = setTimeout(() => stop(new ClipExportError('This clip took too long to prepare. Try a shorter clip.', 504)), 210_000)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    child.stdout.on('data', (chunk: Buffer) => {
      pending += chunk.toString()
      const lines = pending.split('\n'); pending = lines.pop() || ''
      for (const line of lines) {
        const [key, value] = line.split('=')
        if (key === 'frame') frames = Math.max(frames, Number(value) || 0)
        if (key === 'out_time_us') durationMs = Math.max(durationMs, (Number(value) || 0) / 1000)
      }
    })
    child.once('error', () => { failure ??= new ClipExportError('The clip encoder could not start. Please try again later.', 503) })
    child.once('close', code => {
      clearTimeout(timer); signal?.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else if (code !== 0) reject(new ClipExportError('Could not prepare this clip. Check that the uploaded video is available and the clip ends within it.'))
      else resolve({ frames, durationMs })
    })
  })
}

export async function renderClip(input: string, startMs: number, endMs: number, signal?: AbortSignal) {
  // Input is an internally generated presigned URL, never a URL from the request.
  const directory = await mkdtemp(join(tmpdir(), 'filmroom-clip-'))
  const path = join(directory, 'clip.mp4')
  const cleanup = () => rm(directory, { recursive: true, force: true })
  try {
    const result = await encode(clipEncoderArgs(input, path, startMs, endMs), signal)
    signal?.throwIfAborted()
    const info = await stat(path)
    if (info.size >= MAX_CLIP_BYTES) throw new ClipExportError('This clip is too large. Shorten it and try again.', 413)
    // Fail closed on empty or truncated output: -fs and a range beyond EOF can exit 0.
    const duration = endMs - startMs
    if (info.size < 1024 || result.frames < 1 || result.durationMs < duration - 150 || result.durationMs > duration + 250 || result.frames < Math.max(1, Math.floor(duration / 1000 * 30) - 5)) {
      throw new ClipExportError("The saved range is not fully available in this video. Check the clip's in and out points.")
    }
    return { path, size: info.size, cleanup }
  } catch (error) { await cleanup(); throw error }
}

/** Streams the completed MP4 instead of buffering it in the function response.
 * Always removes only this request's temporary file on EOF, cancellation, or error.
 */
export function clipFileStream(path: string, cleanup: () => Promise<void>, signal: AbortSignal, lifetimeMs: number): ReadableStream<Uint8Array> {
  const file = createReadStream(path, { highWaterMark: 256 * 1024 })
  const iterator = file[Symbol.asyncIterator]()
  let finishing: Promise<void> | undefined
  const finish = () => {
    finishing ??= (async () => {
      clearTimeout(timer); signal.removeEventListener('abort', abort); file.destroy(); await cleanup()
    })()
    return finishing
  }
  const abort = () => { file.destroy(new Error('Download cancelled.')) }
  const timer = setTimeout(() => file.destroy(new Error('Download timed out.')), Math.max(1000, lifetimeMs))
  timer.unref()
  signal.addEventListener('abort', abort, { once: true })
  file.once('error', () => { void finish().catch(() => {}) })
  file.once('close', () => { void finish().catch(() => {}) })
  if (signal.aborted) abort()
  return new ReadableStream({
    async pull(controller) {
      try {
        const next = await iterator.next()
        if (next.done) { await finish(); controller.close() }
        else controller.enqueue(new Uint8Array(next.value.buffer, next.value.byteOffset, next.value.byteLength))
      } catch (error) { controller.error(error); await finish() }
    },
    async cancel() { await finish() },
  })
}
