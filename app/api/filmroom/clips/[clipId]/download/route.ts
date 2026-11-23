import { NextRequest, NextResponse } from 'next/server'
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { getVerifiedUser } from '@/lib/filmroom-supabase-server'
import { clipExportFilename, clipRangeError, clipSourceKey } from '@/lib/filmroom-clip-export'
import { acquireExportSlot, ClipExportError, clipFileStream, renderClip } from '@/lib/filmroom-clip-render'

export const runtime = 'nodejs'
export const maxDuration = 300
export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ clipId: string }> }
const privateHeaders = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' }
function problem(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { ...privateHeaders, ...(status === 429 || status === 503 ? { 'Retry-After': '15' } : {}) } })
}

/** POST deliberately accepts only a saved ID, never client-supplied time bounds or a URL. */
export async function POST(request: NextRequest, { params }: Params) {
  const started = Date.now()
  let release: (() => void) | undefined
  let dispose: (() => Promise<void>) | undefined
  try {
    const origin = request.headers.get('origin')
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return problem('Download requests must come from Film Room.', 403)
    const { user, supabase } = await getVerifiedUser(request)
    const { clipId } = await params
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clipId)) return problem('Invalid clip.', 400)
    const { data: clip, error: clipError } = await supabase.from('clips')
      .select('id,game_id,team_id,owner_id,title,start_time_ms,end_time_ms').eq('id', clipId).eq('owner_id', user.id).single()
    if (clipError || !clip || clip.owner_id !== user.id) return problem('Clip not found.', 404)
    const invalid = clipRangeError(clip.start_time_ms, clip.end_time_ms)
    if (invalid) return problem(invalid, 400)
    const { data: game, error: gameError } = await supabase.from('games')
      .select('id,owner_id,team_id,video_url').eq('id', clip.game_id).eq('owner_id', user.id).single()
    if (gameError || !game || game.owner_id !== user.id || game.team_id !== clip.team_id) return problem('Game not found.', 404)
    if (!game.video_url) return problem('Upload the game video before downloading this clip.', 409)
    const endpoint = process.env.CLOUDFLARE_R2_ENDPOINT, bucket = process.env.CLOUDFLARE_R2_BUCKET
    const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID, secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return problem('Clip downloads are not configured on this server.', 503)
    const key = clipSourceKey(game.video_url, game.id, endpoint, bucket, process.env.CLOUDFLARE_R2_CDN_URL)
    if (!key) return problem('Downloads require an original video uploaded to this game in Film Room. External links and demo film cannot be exported.', 422)
    // The upload-session ledger exists even with billing disabled. Do not require
    // the newer billing asset ledger for established uploads.
    const { data: upload, error: uploadError } = await supabase.from('upload_sessions')
      .select('owner_id,game_id,r2_key,status').eq('owner_id', user.id).eq('game_id', game.id).eq('r2_key', key).eq('status', 'complete').maybeSingle()
    if (uploadError) return problem('Could not verify this video upload. Please try again.', 503)
    if (!upload || upload.owner_id !== user.id || upload.game_id !== game.id || upload.r2_key !== key || upload.status !== 'complete') return problem('This video has no verified completed upload. Finish or retry the game upload before exporting clips.', 409)
    request.signal.throwIfAborted()
    release = acquireExportSlot(user.id)
    const client = new S3Client({ region: 'auto', endpoint, credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' })
    let src: string
    try { src = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 600 }) } finally { client.destroy() }
    const file = await renderClip(src, clip.start_time_ms, clip.end_time_ms, request.signal)
    const freeSlot = release
    dispose = async () => { try { await file.cleanup() } finally { freeSlot?.() } }
    const stream = clipFileStream(file.path, dispose, request.signal, 285_000 - (Date.now() - started))
    const response = new NextResponse(stream, { headers: {
      ...privateHeaders, 'Content-Type': 'video/mp4', 'Content-Length': String(file.size),
      'Content-Disposition': 'attachment; filename="' + clipExportFilename(clip) + '"',
      'X-Clip-Id': clip.id, 'X-Clip-Start-Ms': String(clip.start_time_ms), 'X-Clip-End-Ms': String(clip.end_time_ms),
    } })
    // The body now owns cleanup and the concurrency slot.
    release = undefined; dispose = undefined
    return response
  } catch (error) {
    if (error instanceof NextResponse) { error.headers.set('Cache-Control', privateHeaders['Cache-Control']); return error }
    if (error instanceof ClipExportError) return problem(error.message, error.status)
    if (error instanceof Error && error.name === 'AbortError') return problem('Download cancelled.', 499)
    // Never log provider errors or the signed source URL.
    return problem('Could not prepare the clip. Please try again.', 500)
  } finally {
    if (dispose) await dispose()
    release?.()
  }
}
