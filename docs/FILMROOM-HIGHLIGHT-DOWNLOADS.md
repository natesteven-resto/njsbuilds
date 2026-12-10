# Film Room: highlight downloads

## Coach workflow

1. Save a clip and turn on **Mark as highlight** directly beneath its title, or use the star on an existing saved clip.
2. Switch between **All clips** and **Highlights**. Tag, category, and player filters combine with that view.
3. **Download** on a card exports just that saved range as an MP4.
4. **Download highlights** exports every starred clip in the current game as a ZIP containing numbered, individually named MP4s. It deliberately ignores the visible tag/category/player filters; the UI says this explicitly.

Highlight status does not change sharing/privacy. MP4 exports contain footage/audio only, not drawing overlays, comments, or coaching notes. They use H.264/AAC, up to 1080p and 30 fps. Boundaries are accurate to the output frame rate; a millisecond selection cannot create partial video frames.

## Bounded first release

- Each clip: up to 5 minutes and 200 MiB.
- ZIP: up to 100 clips and 256 MiB, checked against actual ZIP bytes including overhead.
- One request at a time in the browser; one active export per owner and at most two per function instance. These are instance-local safety limits, not a global/durable quota.
- Export deadline: 210 seconds inside a 300-second Node function. The completed file is streamed; encoding plus delivery must fit the request deadline. Slow connections/large/high-resolution source can fail with a retry/shorter-clip error. No resumable/background jobs yet.
- The complete ZIP is held in browser memory. The size ceiling is not a guarantee of iPhone/iPad RAM capacity; physical Safari acceptance remains a release gate. Large collections can be downloaded individually.
- An error/cancel stops subsequent requests. No partially completed ZIP is offered as all highlights. The success notice says the download is ready, not that the browser has saved it to disk.

## Access and source guarantees

The new POST /api/filmroom/clips/[clipId]/download accepts only a saved clip ID. Its body cannot override the saved range or input URL. Verified authentication and RLS are followed by explicit clip/game owner and team checks. Only a configured HTTPS R2/CDN origin, the exact games/{gameId}/ object prefix, and a matching completed owned upload_sessions record are accepted. Billing-off uploads work; the newer billing asset ledger is not required.

The service issues a new short-lived R2 URL internally. URLs and provider errors are not returned/logged. FFmpeg receives no shell command, accepts only HTTPS/TLS/TCP and self-contained media demuxers, verifies TLS, and keeps MOV external references disabled (default). External linked video, demo film, and legacy sources without verified upload provenance return a clear error instead of expanding access.

No database migration, public storage, permanent export copy, or new cloud service is required. Saving or starring a clip updates its existing record; downloading does not modify source videos/clips or create database records.

## Encoder packaging

scripts/prepare-filmroom-ffmpeg.cjs runs at root postinstall for Linux x64. It pins both archive and executable SHA-256 for the maintained FFmpeg 8.1 stable-branch build n8.1.3-27-g8dca1586f4 from the October 31, 2026 month-end autobuild (FFmpeg-Builds deletes daily builds after about two weeks but keeps month-end ones; the November 23 pin disappeared on 2026-12-09). This avoids the stale FFmpeg 6.0/6.1.1 binaries in ffmpeg-static. Only the checksum-verified executable and its license are prepared under ignored vendor/filmroom-ffmpeg/. No host package manager changes occur.

The route traces the executable explicitly and excludes unrelated public videos/build documents. Check the exact deployed function bundle stays below Vercel's limit. A local Mac build verifies tracing, not Linux execution.

Local media verification uses FFMPEG_BIN and FFPROBE_BIN. Do not set a Mac path in production. Updating the pinned release requires reviewing the upstream artifact, verifying its archive/binary checksums and Linux x64 header, rerunning media tests, and testing the exact Linux preview. Never switch to an unchecked rolling latest artifact. If the archived upstream download is retired, fail closed and refresh the verified pin.

## Repeatable local checks

- node scripts/filmroom-highlight-ui-test.cjs — real React/Chromium controls with mocked API/export boundaries, 390px viewport and 320px sidebar.
- node scripts/filmroom-clip-download-test.cjs — real client download helper and fflate ZIP behavior with synthetic HTTP/browser boundaries.
- node scripts/filmroom-clip-route-test.cjs — real route authorization/validation with mocked auth, database and rendering boundaries.
- FFMPEG_BIN=/opt/homebrew/bin/ffmpeg FFPROBE_BIN=/opt/homebrew/bin/ffprobe node scripts/filmroom-clip-media-test.cjs — real local FFmpeg against a synthetic HTTPS range server. Injects a private test CA, not disabled TLS verification. Tests audio/color boundaries, silent source, EOF, disguised playlists, >4.5 MiB response, cancellation, deadlines and cleanup. Synthetic short timers/small byte limits are labeled in the report.
- npx tsc --noEmit; targeted ESLint; npm run build; git diff --check.

## Local verification record — November 23, 2026

- 147 React/Chromium UI assertions passed at 390px viewport and 320px sidebar, with API/export boundaries mocked.
- 92 independent client/route regression tests passed. These exercise real ZIP construction and source/owner checks, but mock database/provider/filesystem/process boundaries.
- The review caught and fixed four validation regressions: missing zero-start response headers, MIME prefix confusion, negative saved-clip starts, and overflowing JSON range values.
- 22 real local media checks passed using synthetic source footage and Homebrew FFmpeg: fractional non-keyframe video/audio trim, silent input, source EOF, malicious playlist rejection, a streamed MP4 larger than 4.5 MiB, cancellation, deadlines, and resource cleanup.
- Full TypeScript, targeted ESLint, production build, existing primary-player/video-stream regressions, and whitespace checks passed before release packaging; rerun on any product changes.
- The Linux executable was downloaded and checksum/header-verified. A local Next build traced it into a roughly 172.5 MiB route bundle. This is packaging evidence only, not Linux execution or Vercel streaming proof.

## Release gate (not yet completed)

The feature is source-only until Nate approves publication. Before promoting it, use an authorized Linux/Vercel preview to verify the exact packaged encoder, a complete MP4 response larger than 4.5 MB, private owner authorization and real upload provenance, and a real browser ZIP download. Exercise a representative long/high-resolution clip to validate the maximum range on deployed CPU. Check Safari on a physical device if that is a required usage target. Do not call local fixture results proof of the live service.
