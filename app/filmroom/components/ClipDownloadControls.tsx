'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Loader2, X } from 'lucide-react'
import type { Clip } from '@/types/filmroom'
import { downloadClips, type ClipDownloadProgress } from '@/lib/filmroom-clip-download'

type DownloadClip = Pick<Clip, 'id' | 'title' | 'start_time_ms' | 'end_time_ms'>
type DownloadOptions = { archiveName: string; archive?: boolean }

// One game-level controller keeps a download alive when a clip is filtered out,
// and serializes single-clip and highlight downloads before React rerenders.
export function useClipDownloads() {
  const controllerRef = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<ClipDownloadProgress | null>(null)
  const [clipIds, setClipIds] = useState<string[]>([])
  const [canceling, setCanceling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => () => {
    controllerRef.current?.abort()
    controllerRef.current = null
  }, [])

  const startDownload = useCallback(async (clips: DownloadClip[], options: DownloadOptions) => {
    if (controllerRef.current || clips.length === 0) return
    const controller = new AbortController()
    controllerRef.current = controller
    // Freeze the selection at the click, even if highlights change during export.
    const selection = clips.map(({ id, title, start_time_ms, end_time_ms }) => ({ id, title, start_time_ms, end_time_ms }))
    setClipIds(selection.map(clip => clip.id))
    setProgress({ completed: 0, total: selection.length, title: selection[0].title, phase: 'preparing' })
    setCanceling(false)
    setError(null)
    setNotice(null)
    try {
      await downloadClips(selection, {
        ...options,
        signal: controller.signal,
        onProgress: next => {
          if (controllerRef.current === controller && !controller.signal.aborted) setProgress(next)
        },
      })
      if (controllerRef.current === controller) {
        setNotice(controller.signal.aborted ? 'Download canceled.' : 'Download ready. Check your browser’s downloads.')
      }
    } catch (err) {
      if (controllerRef.current === controller) {
        if (controller.signal.aborted) setNotice('Download canceled.')
        else setError(err instanceof Error ? err.message : 'Could not download clips. Please try again.')
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
        setProgress(null)
        setClipIds([])
        setCanceling(false)
      }
    }
  }, [])

  const cancelDownload = useCallback(() => {
    if (!controllerRef.current || controllerRef.current.signal.aborted) return
    setCanceling(true)
    controllerRef.current.abort()
  }, [])

  return { startDownload, cancelDownload, progress, clipIds, busy: progress !== null, canceling, error, notice }
}

export function ClipDownloadControls({ highlights, archiveName, downloads, disabled = false }: {
  highlights: DownloadClip[]
  archiveName: string
  downloads: ReturnType<typeof useClipDownloads>
  disabled?: boolean
}) {
  const { progress, busy, canceling, error, notice, startDownload, cancelDownload } = downloads
  const completed = progress ? Math.min(progress.total, Math.max(0, progress.completed)) : 0
  const current = progress ? Math.min(progress.total, completed + 1) : 0
  const progressLabel = !progress ? '' : progress.phase === 'packing' ? 'Packing highlight ZIP' : `${progress.phase === 'preparing' ? 'Preparing' : 'Downloading'} clip ${current} of ${progress.total}`

  return (
    <div className="space-y-2 shrink-0" onKeyDown={event => event.stopPropagation()}>
      <button type="button" disabled={disabled || busy || highlights.length === 0}
        onClick={() => { void startDownload(highlights, { archiveName, archive: true }) }}
        className="fr-btn w-full justify-center" style={{ minHeight: 44 }}
        aria-label={`Download all ${highlights.length} highlights in this game as ZIP`}>
        <Download className="w-4 h-4 shrink-0" aria-hidden /> Download highlights <span className="fr-mono">({highlights.length})</span>
      </button>
      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--fr-ink3)' }}>
        {highlights.length ? 'All highlights in this game, regardless of filters. ZIP of MP4 footage; drawings and notes aren’t included.' : 'Star a clip to include it in a highlight download.'}
      </p>
      {progress && (
        <div className="fr-cell p-3 space-y-2" aria-label="Clip download progress" aria-busy="true">
          <div className="flex items-start gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" style={{ color: 'var(--fr-accent)' }} aria-hidden />
            <div className="min-w-0 flex-1" role="status" aria-live="polite" aria-atomic="true">
              <p className="text-xs font-semibold" style={{ color: 'var(--fr-ink)' }}>{canceling ? 'Canceling download…' : progressLabel}</p>
              <p className="text-[11px] mt-1 break-words" style={{ color: 'var(--fr-ink2)' }}>{progress.title}</p>
              <p className="text-[11px] mt-1" style={{ color: 'var(--fr-ink3)' }}>{completed} of {progress.total} clips ready</p>
            </div>
          </div>
          <progress className="block w-full h-1.5" value={completed} max={progress.total} aria-label="Clips ready to save" style={{ accentColor: 'var(--fr-accent)' }} />
          <button type="button" onClick={cancelDownload} disabled={canceling} className="fr-btn w-full justify-center" style={{ minHeight: 40 }}>
            <X className="w-3.5 h-3.5" aria-hidden /> {canceling ? 'Canceling…' : 'Cancel download'}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-xs leading-relaxed break-words" style={{ color: 'var(--fr-bad)' }}>{error}</p>}
      {notice && <p role="status" className="text-xs leading-relaxed" style={{ color: 'var(--fr-ink2)' }}>{notice}</p>}
    </div>
  )
}
