// Pin a maintained FFmpeg stable-branch build rather than the 2023 binary in
// ffmpeg-static. Runs during Linux deployment install; no host-wide installation.
const fs = require('node:fs/promises')
const { createReadStream, createWriteStream } = require('node:fs')
const { createHash } = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { execFileSync } = require('node:child_process')
const { tmpdir } = require('node:os')
const path = require('node:path')
// Pinned to a month-end autobuild: FFmpeg-Builds deletes daily builds after ~2 weeks but keeps the last one of each month.
const release = 'autobuild-2026-10-31-12-59'
const name = 'ffmpeg-n8.1.3-27-g8dca1586f4-linux64-gpl-8.1'
const archiveHash = '41e9c565594c390622cf968d82fa4135d9e9a11d06c1515644288cbc844e3380'
const binaryHash = '6ad8e7b802374502e927fdcf6de8019f4f24cac3c80fbfe3b41eda6f08648b55'
const url = 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/' + release + '/' + name + '.tar.xz'
const destination = path.resolve(__dirname, '../vendor/filmroom-ffmpeg')
async function digest(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
async function main() {
  if (process.platform !== 'linux' && !process.argv.includes('--download-linux')) {
    console.log('Film Room: Linux encoder is prepared on deployment. Local media tests use FFMPEG_BIN.')
    return
  }
  if (process.platform === 'linux' && process.arch !== 'x64') throw new Error('Film Room exports require Linux x64 or an explicitly prepared compatible encoder.')
  try {
    const cached = JSON.parse(await fs.readFile(path.join(destination, 'manifest.json'), 'utf8'))
    if (cached.archiveSha256 === archiveHash && cached.binarySha256 === binaryHash && binaryHash === await digest(path.join(destination, 'ffmpeg'))) {
      console.log('Film Room: verified cached FFmpeg 8.1 stable-branch encoder.')
      return
    }
  } catch { /* A missing or changed cached file must be downloaded and verified. */ }
  const temp = await fs.mkdtemp(path.join(tmpdir(), 'filmroom-encoder-'))
  try {
    const archive = path.join(temp, 'ffmpeg.tar.xz')
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok || !response.body) throw new Error('Encoder download failed: HTTP ' + response.status + '. Retry installation; no unverified fallback will be used.')
    const hash = createHash('sha256'); let bytes = 0
    const check = new Transform({ transform(chunk, encoding, callback) {
      bytes += chunk.length
      if (bytes > 170 * 1024 * 1024) return callback(new Error('Encoder archive exceeds its expected size.'))
      hash.update(chunk); callback(null, chunk)
    } })
    await pipeline(Readable.fromWeb(response.body), check, createWriteStream(archive, { mode: 0o600 }))
    if (hash.digest('hex') !== archiveHash) throw new Error('Encoder checksum mismatch. Refusing to install.')
    // Extract ONLY the two pinned members after verifying the entire archive.
    execFileSync('tar', ['-xJf', archive, '-C', temp, name + '/bin/ffmpeg', name + '/LICENSE.txt'], { timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] })
    const binary = path.join(temp, name, 'bin/ffmpeg')
    if (await digest(binary) !== binaryHash) throw new Error('Encoder binary checksum mismatch.')
    const handle = await fs.open(binary, 'r'); const header = Buffer.alloc(20)
    try { await handle.read(header, 0, header.length, 0) } finally { await handle.close() }
    if (header.subarray(0, 4).toString('hex') !== '7f454c46' || header[4] !== 2 || header.readUInt16LE(18) !== 62) throw new Error('Expected an ELF Linux x86-64 encoder.')
    if ((await fs.stat(binary)).size > 210 * 1024 * 1024) throw new Error('Encoder exceeds deployment bundle budget.')
    await fs.chmod(binary, 0o755)
    if (process.platform === 'linux') {
      const version = execFileSync(binary, ['-version'], { timeout: 10_000, encoding: 'utf8' })
      if (!/^ffmpeg version n?8\.1\.3/.test(version)) throw new Error('Unexpected encoder version.')
    }
    await fs.mkdir(destination, { recursive: true })
    await fs.copyFile(binary, path.join(destination, 'ffmpeg.new'))
    await fs.chmod(path.join(destination, 'ffmpeg.new'), 0o755)
    await fs.rename(path.join(destination, 'ffmpeg.new'), path.join(destination, 'ffmpeg'))
    await fs.copyFile(path.join(temp, name, 'LICENSE.txt'), path.join(destination, 'LICENSE.txt'))
    const manifest = { release, source: url, archiveSha256: archiveHash, binarySha256: await digest(path.join(destination, 'ffmpeg')), binaryBytes: (await fs.stat(binary)).size }
    await fs.writeFile(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.log('Film Room: checksum-verified Linux encoder prepared (' + manifest.binaryBytes + ' bytes).')
  } finally { await fs.rm(temp, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
