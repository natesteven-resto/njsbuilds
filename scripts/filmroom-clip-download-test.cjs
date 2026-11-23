/**
 * Offline regression tests for the actual browser export helper.
 * Run: node --test scripts/filmroom-clip-download-test.cjs
 *
 * TypeScript is transpiled into an isolated VM; fflate, Blob, Response and web
 * streams are real. Only fetch, the DOM save boundary, and timers are mocked.
 * Synthetic ftyp-tagged bytes are deliberately NOT a decodable video fixture.
 * Size-limit tests explicitly override exported constants in the VM dependency;
 * production source/constants are never edited and no network request is made.
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const ts = require('typescript')
const fflate = require('fflate')

const root = path.resolve(__dirname, '..')
const codeCache = new Map()
function load(file, dependencies = {}, globals = {}) {
  if (!codeCache.has(file)) {
    codeCache.set(file, ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText)
  }
  const module = { exports: {} }
  vm.runInNewContext(codeCache.get(file), {
    module, exports: module.exports,
    require(name) {
      assert(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`)
      return dependencies[name]
    },
    URL, Blob, Response, Headers, ReadableStream, AbortController, DOMException,
    Error, Uint8Array, ArrayBuffer, console,
    ...globals,
  }, { filename: file })
  return module.exports
}
const rules = load('lib/filmroom-clip-export.ts')
const id = number => `11111111-1111-4111-8111-${String(number).padStart(12, '0')}`
const clip = (number = 1, extra = {}) => ({
  id: id(number), title: 'Duplicate title', start_time_ms: 1234, end_time_ms: 5234, ...extra,
})
function payload(seed = 1, size = 1200) {
  const data = Uint8Array.from({ length: size }, (_, index) => (index + seed) % 251)
  data.set([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109], 0)
  return data
}
function responseFor(saved, data = payload(), overrides = {}) {
  const headers = new Headers({
    'content-type': 'video/mp4', 'content-length': String(data.byteLength),
    'x-clip-id': saved.id, 'x-clip-start-ms': String(saved.start_time_ms),
    'x-clip-end-ms': String(saved.end_time_ms),
  })
  for (const [key, value] of Object.entries(overrides.headers || {})) {
    if (value === null) headers.delete(key)
    else headers.set(key, value)
  }
  // Deliberately split the MP4 signature over several chunks.
  const chunks = [data.slice(0, 3), data.slice(3, 6), data.slice(6, 19), data.slice(19)]
  let index = 0
  const body = Object.hasOwn(overrides, 'body') ? overrides.body : new ReadableStream({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++])
      else controller.close()
    },
  }, { highWaterMark: 0 })
  return new Response(body, { headers, status: overrides.status || 200 })
}
function harness(responder, constants = {}) {
  const calls = [], saves = [], objects = new Map(), timers = [], revoked = []
  let appended = 0, removed = 0
  class TestURL extends URL {
    static createObjectURL(blob) {
      const url = `blob:clip-test/${objects.size}`
      objects.set(url, blob)
      return url
    }
    static revokeObjectURL(url) { revoked.push(url) }
  }
  const download = load('lib/filmroom-clip-download.ts', {
    fflate,
    './filmroom-clip-export': { ...rules, ...constants },
  }, {
    URL: TestURL,
    window: { setTimeout(fn, delay) { timers.push({ fn, delay }); return timers.length } },
    document: {
      body: { appendChild() { appended += 1 } },
      createElement(tag) {
        assert.equal(tag, 'a')
        return {
          style: {},
          click() { saves.push({ name: this.download, blob: objects.get(this.href) }) },
          remove() { removed += 1 },
        }
      },
    },
    async fetch(url, options) {
      calls.push({ url, options })
      assert.equal(options.method, 'POST')
      assert.equal(options.credentials, 'same-origin')
      assert.equal(options.cache, 'no-store')
      assert.equal(options.body, undefined, 'Client must never send source URLs or time bounds')
      return responder(url, options, calls.length - 1)
    },
  })
  return {
    ...download, calls, saves, timers, revoked,
    domCounts: () => ({ appended, removed }),
  }
}
const options = extra => ({ archiveName: 'Game highlights.zip', ...extra })
async function expectFailure(h, selection, pattern, extra = {}) {
  await assert.rejects(h.downloadClips(selection, options(extra)), pattern)
  assert.equal(h.saves.length, 0, 'Failed exports must never click a download anchor')
}

test('range validation: finite safe integer bounds and exact five-minute edge', () => {
  for (const [start, end] of [[-1, 1000], [0, 0], [2, 1], [NaN, 1000], [0, Infinity], [0, -Infinity], [1.5, 10], ['0', 1000], [null, 1000], [0, Number.MAX_SAFE_INTEGER + 1]]) {
    assert.match(rules.clipRangeError(start, end), /invalid saved range/)
  }
  assert.equal(rules.clipRangeError(1234, 301234), null)
  assert.match(rules.clipRangeError(1234, 301235), /5 minutes/)
})

test('filename sanitization removes traversal, quotes, controls, Unicode accents and reserved names', () => {
  assert.equal(rules.safeExportName('../../Café: game\\final\r\n"<>?*'), 'Cafe-game-final')
  assert.equal(rules.safeExportName(' ._- '), 'clip')
  for (const name of ['CON', 'nul', 'LPT1', 'com9']) assert.equal(rules.safeExportName(name), `clip-${name}`)
  assert.equal(rules.safeExportName('x'.repeat(200)).length, 90)
  assert.equal(rules.clipExportFilename(clip(1, { title: 'Café / play', start_time_ms: 3661234, end_time_ms: 3665234 })), 'Cafe-play_01-01-01-01-01-05.mp4')
})

test('single MP4 saves exact bytes, sanitized name, and revokes URL only after Safari grace period', async () => {
  const saved = clip(1, { title: '../Café "nice" / shot' }), data = payload(7)
  const h = harness(() => responseFor(saved, data))
  await h.downloadClips([saved], options())
  assert.equal(h.saves.length, 1)
  assert.equal(h.saves[0].name, 'Cafe-nice-shot_00-00-01-00-00-05.mp4')
  assert.equal(h.saves[0].blob.type, 'video/mp4')
  assert.deepEqual(new Uint8Array(await h.saves[0].blob.arrayBuffer()), data)
  assert.deepEqual(h.domCounts(), { appended: 1, removed: 1 })
  assert.equal(h.revoked.length, 0)
  assert.equal(h.timers[0].delay, 60000)
  h.timers[0].fn()
  assert.equal(h.revoked.length, 1)
})

test('35 duplicate-title clips are fetched sequentially, all ZIP members retain exact MP4 bytes', async () => {
  const clips = Array.from({ length: 35 }, (_, index) => clip(index + 1))
  let outstanding = false, ended = 0
  const progress = []
  const h = harness((_url, _request, index) => {
    assert.equal(outstanding, false, 'Previous response must reach EOF before next request')
    outstanding = true
    const data = payload(index + 1)
    let sent = false
    const body = new ReadableStream({
      async pull(controller) {
        await Promise.resolve()
        if (!sent) { sent = true; controller.enqueue(data) }
        else { outstanding = false; ended += 1; controller.close() }
      },
    }, { highWaterMark: 0 })
    return responseFor(clips[index], data, { body })
  })
  await h.downloadClips(clips, options({ onProgress: event => progress.push({ ...event }) }))
  assert.equal(ended, 35)
  assert.equal(h.calls.length, 35)
  assert.equal(h.saves.length, 1)
  assert.equal(h.saves[0].blob.type, 'application/zip')
  const entries = fflate.unzipSync(new Uint8Array(await h.saves[0].blob.arrayBuffer()))
  assert.equal(Object.keys(entries).length, 35)
  clips.forEach((saved, index) => {
    assert.equal(h.calls[index].url, `/api/filmroom/clips/${saved.id}/download`)
    const name = `${String(index + 1).padStart(3, '0')}-Duplicate-title_00-00-01-00-00-05.mp4`
    assert.deepEqual(entries[name], payload(index + 1), `ZIP member ${index + 1}`)
  })
  assert.deepEqual(progress.at(-1), { completed: 35, total: 35, title: '', phase: 'packing' })
})

test('one selected highlight can force a real ZIP and sanitize the archive title', async () => {
  const saved = clip(), h = harness(() => responseFor(saved))
  await h.downloadClips([saved], options({ archive: true, archiveName: '../Café "game".ZIP' }))
  assert.equal(h.saves[0].name, 'Cafe-game.zip')
  const entries = fflate.unzipSync(new Uint8Array(await h.saves[0].blob.arrayBuffer()))
  assert.equal(Object.keys(entries).length, 1)
  assert.deepEqual(Object.values(entries)[0], payload())
})

test('selection is snapshotted before awaited fetches or caller edits', async () => {
  const selection = [clip(1), clip(2)]
  const original = selection.map(saved => ({ ...saved }))
  const h = harness((_url, _request, index) => {
    if (index === 0) {
      selection[1].id = id(99)
      selection[1].title = 'Changed'
      selection[1].start_time_ms = 9900
      selection.push(clip(3))
    }
    return responseFor(original[index], payload(index))
  })
  await h.downloadClips(selection, options())
  assert.equal(h.calls.length, 2)
  assert.match(h.calls[1].url, new RegExp(original[1].id))
  const entries = fflate.unzipSync(new Uint8Array(await h.saves[0].blob.arrayBuffer()))
  assert.equal(Object.keys(entries).length, 2)
  assert(Object.keys(entries).every(name => !name.includes('Changed')))
})

test('exactly 100 clips succeed; 101, empty, invalid ID/range fail before any request', async () => {
  const selection = Array.from({ length: 100 }, (_, index) => clip(index + 1))
  const good = harness((_url, _options, index) => responseFor(selection[index], payload(index)))
  await good.downloadClips(selection, options())
  assert.equal(good.calls.length, 100)
  assert.equal(Object.keys(fflate.unzipSync(new Uint8Array(await good.saves[0].blob.arrayBuffer()))).length, 100)
  for (const invalid of [[], [...selection, clip(101)], [clip(1, { id: '../../secret' })], [clip(1, { start_time_ms: NaN })], [clip(1, { end_time_ms: 400000 })]]) {
    const h = harness(() => { throw new Error('Unexpected network call') })
    await expectFailure(h, invalid, /highlight first|100 clips|invalid|5 minutes/)
    assert.equal(h.calls.length, 0)
  }
})

for (const [status, message] of [[401, 'session expired'], [404, 'Clip not found'], [409, 'Upload missing'], [422, 'Unsupported source'], [500, 'Encoder unavailable']]) {
  test(`HTTP ${status} stops the batch without a saved ZIP`, async () => {
    const clips = [clip(1), clip(2), clip(3)]
    const h = harness((_url, _request, index) => index === 1
      ? Response.json({ error: message }, { status }) : responseFor(clips[index]))
    await expectFailure(h, clips, new RegExp(message + '.*No ZIP was saved', 'i'))
    assert.equal(h.calls.length, 2, 'Failure must prevent third encode')
    assert(h.calls.at(-1).options.signal.aborted)
  })
}

const badResponses = [
  ['wrong MIME', { headers: { 'content-type': 'text/html' } }, /playable clip/],
  ['wrong clip', { headers: { 'x-clip-id': id(99) } }, /changed/],
  ['wrong start', { headers: { 'x-clip-start-ms': '0' } }, /changed/],
  ['wrong end', { headers: { 'x-clip-end-ms': '6000' } }, /changed/],
  ['missing identity', { headers: { 'x-clip-id': null } }, /changed/],
  ['missing range', { headers: { 'x-clip-end-ms': null } }, /changed/],
  ['invalid length', { headers: { 'content-length': 'NaN' } }, /invalid or oversized/],
  ['zero length', { headers: { 'content-length': '0' } }, /invalid or oversized/],
  ['negative length', { headers: { 'content-length': '-1' } }, /invalid or oversized/],
  ['fractional length', { headers: { 'content-length': '1.5' } }, /invalid or oversized/],
  ['too-big declared length', { headers: { 'content-length': String(rules.MAX_CLIP_BYTES + 1) } }, /invalid or oversized/],
  ['truncated body', { headers: { 'content-length': '1201' } }, /incomplete/],
  ['longer than declared', { headers: { 'content-length': '1199' } }, /larger than expected/],
  ['missing body', { body: null }, /playable clip/],
]
for (const [name, override, expected] of badResponses) {
  test(`rejects ${name} without saving`, async () => {
    const saved = clip(), h = harness(() => responseFor(saved, payload(), override))
    await expectFailure(h, [saved], expected)
  })
}

test('missing start header cannot authenticate a zero-start saved range', async () => {
  const saved = clip(1, { start_time_ms: 0 })
  const h = harness(() => responseFor(saved, payload(), { headers: { 'x-clip-start-ms': null } }))
  await expectFailure(h, [saved], /changed/)
})

test('MIME prefix lookalikes are not accepted as video/mp4', async () => {
  const saved = clip(), h = harness(() => responseFor(saved, payload(), { headers: { 'content-type': 'video/mp4-malformed' } }))
  await expectFailure(h, [saved], /playable clip/)
})

test('valid MIME parameters and absent Content-Length support streamed delivery', async () => {
  const saved = clip(), h = harness(() => responseFor(saved, payload(), { headers: { 'content-type': 'video/mp4; charset=binary', 'content-length': null } }))
  await h.downloadClips([saved], options())
  assert.equal(h.saves.length, 1)
})

test('short bodies and invalid MP4 signatures are rejected', async () => {
  for (const data of [payload(1, 1023), new Uint8Array(1200)]) {
    const saved = clip(), h = harness(() => responseFor(saved, data))
    await expectFailure(h, [saved], /incomplete/)
  }
})

test('reader failure after a successful member never offers a partial archive', async () => {
  const clips = [clip(1), clip(2), clip(3)]
  const body = new ReadableStream({ pull(controller) { controller.error(new Error('Synthetic connection reset')) } }, { highWaterMark: 0 })
  const h = harness((_url, _request, index) => responseFor(clips[index], payload(), index === 1 ? { body } : {}))
  await expectFailure(h, clips, /connection reset.*No ZIP was saved/)
  assert.equal(h.calls.length, 2)
})

test('pre-cancelled signal prevents all fetches', async () => {
  const controller = new AbortController(), h = harness(() => { throw new Error('Unexpected fetch') })
  controller.abort()
  await expectFailure(h, [clip()], { name: 'AbortError' }, { signal: controller.signal })
  assert.equal(h.calls.length, 0)
})

test('cancel while fetch is pending aborts its signal and prevents later requests', async () => {
  const controller = new AbortController()
  const h = harness((_url, request) => new Promise((_resolve, reject) => {
    request.signal.addEventListener('abort', () => reject(new DOMException('Aborted fetch', 'AbortError')), { once: true })
    queueMicrotask(() => controller.abort())
  }))
  await expectFailure(h, [clip(1), clip(2)], { name: 'AbortError' }, { signal: controller.signal })
  assert.equal(h.calls.length, 1)
  assert(h.calls[0].options.signal.aborted)
})

test('cancel during body read cancels the reader and leaves no archive', async () => {
  const controller = new AbortController()
  let cancelled = 0, pulls = 0
  const saved = clip()
  const body = new ReadableStream({
    pull(stream) {
      pulls += 1
      stream.enqueue(payload())
      controller.abort()
    },
    cancel() { cancelled += 1 },
  }, { highWaterMark: 0 })
  const h = harness(() => responseFor(saved, payload(), { body }))
  await expectFailure(h, [saved, clip(2)], { name: 'AbortError' }, { signal: controller.signal })
  assert.equal(pulls, 1)
  assert.equal(cancelled, 1)
  assert.equal(h.calls.length, 1)
})

test('EXPLICIT 1300-byte clip cap catches unannounced oversized bodies', async () => {
  const saved = clip(), h = harness(() => responseFor(saved, payload(1, 1400), { headers: { 'content-length': null } }), { MAX_CLIP_BYTES: 1300 })
  await expectFailure(h, [saved], /larger than expected/)
})

test('EXPLICIT tiny archive cap counts central-directory/ZIP overhead, not just MP4 bytes', async () => {
  const saved = clip(), baseline = harness(() => responseFor(saved))
  await baseline.downloadClips([saved], options({ archive: true }))
  const exactSize = baseline.saves[0].blob.size
  assert(exactSize > payload().length)
  const atLimit = harness(() => responseFor(saved), { MAX_ARCHIVE_BYTES: exactSize })
  await atLimit.downloadClips([saved], options({ archive: true }))
  assert.equal(atLimit.saves[0].blob.size, exactSize)
  const overLimit = harness(() => responseFor(saved), { MAX_ARCHIVE_BYTES: exactSize - 1 })
  await expectFailure(overLimit, [saved], /256 MB ZIP limit/, { archive: true })
  assert(overLimit.calls[0].options.signal.aborted)
})

test('EXPLICIT 2000-byte archive cap aborts streamed payload and skips remaining clips', async () => {
  const clips = [clip(1), clip(2), clip(3)]
  let cancelled = 0
  const h = harness((_url, _request, index) => {
    let sent = false
    const body = new ReadableStream({
      pull(controller) {
        if (!sent) { sent = true; controller.enqueue(payload(index)) }
        else controller.close()
      },
      cancel() { cancelled += 1 },
    }, { highWaterMark: 0 })
    return responseFor(clips[index], payload(index), { body, headers: { 'content-length': null } })
  }, { MAX_ARCHIVE_BYTES: 2000 })
  await expectFailure(h, clips, /256 MB ZIP limit/)
  assert.equal(h.calls.length, 2)
  assert.equal(cancelled, 1)
  assert(h.calls[1].options.signal.aborted)
})
