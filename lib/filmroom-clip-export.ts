/** Shared, browser-safe rules for downloadable saved clips. */
export const MAX_CLIP_DURATION_MS = 5 * 60 * 1000
export const MAX_CLIP_BYTES = 200 * 1024 * 1024
export const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024
export const MAX_ARCHIVE_CLIPS = 100
export type DownloadableClip = { id: string; title: string; start_time_ms: number; end_time_ms: number }

export function clipRangeError(start: unknown, end: unknown): string | null {
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) {
    return 'This clip has an invalid saved range. Edit its in and out points, then try again.'
  }
  if (end - start > MAX_CLIP_DURATION_MS) return 'Downloads support clips up to 5 minutes. Shorten this clip, then try again.'
  return null
}

export function safeExportName(value: string): string {
  const clean = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 _.-]/g, '-').replace(/[ ._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)
  const base = clean || 'clip'
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(base) ? 'clip-' + base : base
}
function exportTime(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join('-')
}
export function clipExportFilename(clip: DownloadableClip): string {
  return safeExportName(clip.title) + '_' + exportTime(clip.start_time_ms) + '-' + exportTime(clip.end_time_ms) + '.mp4'
}

/** Only configured R2 origins and this game's immutable upload prefix are accepted.
 * No arbitrary network URLs, substring host matching, traversal, or other game's objects.
 */
export function clipSourceKey(source: string, gameId: string, endpoint: string, bucket: string, cdn?: string): string | null {
  try {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(gameId) || !/^[a-z0-9][a-z0-9-]*$/.test(bucket)) return null
    const url = new URL(source), storage = new URL(endpoint)
    if (url.protocol !== 'https:' || storage.protocol !== 'https:' || url.username || url.password || url.port || storage.port) return null
    if (!/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(storage.hostname)) return null
    let path: string | null = null
    if (url.origin === storage.origin && url.pathname.startsWith('/' + bucket + '/')) path = url.pathname.slice(bucket.length + 2)
    else if (url.hostname === bucket + '.' + storage.hostname) path = url.pathname.slice(1)
    else if (cdn) {
      const publicBase = new URL(cdn)
      const prefix = publicBase.pathname.replace(/\/$/, '') + '/'
      if (publicBase.protocol === 'https:' && !publicBase.username && !publicBase.password && url.origin === publicBase.origin && url.pathname.startsWith(prefix)) path = url.pathname.slice(prefix.length)
    }
    if (!path) return null
    const key = decodeURIComponent(path)
    if (!key.startsWith('games/' + gameId + '/') || /[\u0000-\u001f\u007f\\]/.test(key) || key.split('/').some(part => !part || part === '.' || part === '..')) return null
    return key
  } catch { return null }
}
