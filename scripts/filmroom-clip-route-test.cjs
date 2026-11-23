/**
 * Offline saved-clip route / renderer regression tests.
 * Run: node --test scripts/filmroom-clip-route-test.cjs
 *
 * Executes the real POST download, POST/PATCH clips, export rules and renderer
 * through TypeScript VM transpilation. NextRequest/NextResponse and Node/web
 * streams are real. Auth, Supabase, S3 signing, filesystem, child process and
 * timers are explicit in-memory fakes: no account, network, FFmpeg invocation,
 * production mutation, or temporary on-disk media is needed.
 *
 * This proves orchestration/contracts, not real codec accuracy, RLS deployment,
 * Linux binary packaging, Vercel streaming, Safari saves, or production capacity.
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { Readable } = require('node:stream')
const ts = require('typescript')
const { NextRequest, NextResponse } = require('next/server')

const root = path.resolve(__dirname, '..')
const compiled = new Map()
function load(file, dependencies = {}, globals = {}) {
  if (!compiled.has(file)) {
    compiled.set(file, ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText)
  }
  const module = { exports: {} }
  vm.runInNewContext(compiled.get(file), {
    module, exports: module.exports,
    require(name) {
      assert(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`)
      return dependencies[name]
    },
    URL, Error, Buffer, Uint8Array, ReadableStream, AbortController, DOMException,
    console, Date,
    ...globals,
  }, { filename: file })
  return module.exports
}
const plain = value => JSON.parse(JSON.stringify(value))
const tick = () => new Promise(resolve => setImmediate(resolve))
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
const rules = load('lib/filmroom-clip-export.ts')
const OWNER = 'fixture-owner', FOREIGN = 'different-owner', TEAM = 'fixture-team'
const GAME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER_GAME = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const CLIP = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const ENDPOINT = 'https://' + 'a'.repeat(32) + '.r2.cloudflarestorage.com'
const BUCKET = 'fixture-videos'
const CDN = 'https://video.example.test'
const KEY = `games/${GAME}/upload.mp4`
const SOURCE = `${CDN}/${KEY}?old-signature=unused`
const FRESH_URL = `${ENDPOINT}/${BUCKET}/${KEY}?signature=synthetic-test-only`
const media = Buffer.alloc(1200, 7)
media.write('ftyp', 4, 'ascii')

function fixture() {
  return {
    clips: [{ id: CLIP, game_id: GAME, team_id: TEAM, owner_id: OWNER, title: '../Café "shot"',
      start_time_ms: 1234, end_time_ms: 5234, is_highlight: true, parent_shared: false,
      tags: ['defense'], drawing_data: { lines: [1] }, coaching_note: 'Keep hands up',
      category: 'defense', play_type: 'closeout', primary_player_id: null }],
    games: [{ id: GAME, owner_id: OWNER, team_id: TEAM, video_url: SOURCE }],
    upload_sessions: [{ owner_id: OWNER, game_id: GAME, r2_key: KEY, status: 'complete' }],
    players: [], clip_players: [],
  }
}
function harness(config = {}) {
  const rows = fixture()
  config.mutate?.(rows)
  const calls = { queries: [], writes: [], signs: [], clients: [], spawns: [], directories: [], removed: [], streams: [], timers: [], auth: 0 }
  const env = {
    CLOUDFLARE_R2_ENDPOINT: ENDPOINT, CLOUDFLARE_R2_BUCKET: BUCKET,
    CLOUDFLARE_R2_CDN_URL: CDN, CLOUDFLARE_R2_ACCESS_KEY_ID: 'test-only-id',
    CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'test-only-secret', FILMROOM_BILLING_ENABLED: 'false',
    ...config.env,
  }
  const db = {
    from(table) {
      assert(Object.hasOwn(rows, table), `Unexpected table, including billing asset ledger: ${table}`)
      let action = 'select', values
      const query = { table, filters: [], action, columns: undefined }
      calls.queries.push(query)
      const q = {
        select(columns) { query.columns = columns; return q },
        eq(column, value) { query.filters.push([column, value]); return q },
        in(column, values) { query.filters.push([column, values]); return q },
        order() { return q },
        insert(value) { action = query.action = 'insert'; values = value; return q },
        update(value) { action = query.action = 'update'; values = value; return q },
        delete() { action = query.action = 'delete'; return q },
        single() { return execute(true) },
        maybeSingle() { return execute(true) },
        then(resolve, reject) { return execute(false).then(resolve, reject) },
      }
      async function execute(single) {
        if (config.dbError === table) return { data: null, error: { message: 'Synthetic database failure' } }
        const matches = row => config.ignoreFilters || query.filters.every(([column, value]) => Array.isArray(value) ? value.includes(row[column]) : row[column] === value)
        let result = rows[table].filter(matches)
        if (action === 'insert') {
          const inserted = (Array.isArray(values) ? values : [values]).map(value => ({ id: CLIP, ...value }))
          rows[table].push(...inserted)
          result = inserted
          calls.writes.push({ table, action, values: plain(values), filters: plain(query.filters) })
        } else if (action === 'update') {
          result.forEach(row => Object.assign(row, values))
          calls.writes.push({ table, action, values: plain(values), filters: plain(query.filters) })
        } else if (action === 'delete') {
          rows[table] = rows[table].filter(row => !matches(row))
          calls.writes.push({ table, action, filters: plain(query.filters) })
        }
        return { data: single ? result[0] || null : result, error: null }
      }
      return q
    },
  }
  const auth = {
    async getVerifiedUser() {
      calls.auth += 1
      if (config.unauthenticated) throw NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      return { user: { id: OWNER }, supabase: db }
    },
    createServiceClient() { return db },
    assertOwner(actual, expected) {
      if (actual !== expected) throw NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    },
  }
  function fakeTimeout(fn, delay) {
    const timer = { fn, delay, cleared: false, unref() {} }
    calls.timers.push(timer)
    if (config.encodeTimeout && delay === 210000) queueMicrotask(fn)
    return timer
  }
  function spawn(binary, args, options) {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    const record = { binary, args: Array.from(args), options: plain(options), child, kills: [], closed: false }
    child.once('close', () => { record.closed = true })
    calls.spawns.push(record)
    child.kill = signal => {
      record.kills.push(signal)
      queueMicrotask(() => child.emit('close', null))
      return true
    }
    queueMicrotask(() => {
      if (config.onSpawn) config.onSpawn(record)
      if (config.stallEncoder || config.encodeTimeout) return
      if (config.spawnError) child.emit('error', new Error('SENSITIVE synthetic provider details'))
      const frames = config.frames ?? 120
      const duration = config.durationMs ?? 4000
      // Split progress across chunks, as a real child process may do.
      child.stdout.emit('data', Buffer.from(`frame=${frames}\nout_time_`))
      child.stdout.emit('data', Buffer.from(`us=${duration * 1000}\nprogress=end\n`))
      child.emit('close', config.exitCode ?? 0)
    })
    return child
  }
  const render = load('lib/filmroom-clip-render.ts', {
    'node:child_process': { spawn },
    'node:fs': {
      createReadStream(file, options) {
        assert.equal(options.highWaterMark, 256 * 1024)
        const stream = config.makeStream ? config.makeStream() : Readable.from([media.slice(0, 600), media.slice(600)])
        calls.streams.push({ file, stream })
        return stream
      },
    },
    'node:fs/promises': {
      async mkdtemp(prefix) {
        const directory = prefix + 'unit-' + (calls.directories.length + 1)
        calls.directories.push(directory)
        return directory
      },
      async stat() { if (config.statError) throw new Error('Synthetic stat failure'); return { size: config.size ?? media.length } },
      async rm(directory, options) {
        assert(calls.directories.includes(directory), 'Cleanup may remove only the generated request directory')
        assert.deepEqual(plain(options), { recursive: true, force: true })
        const encoder = calls.spawns.find(record => record.args.at(-1) === path.join(directory, 'clip.mp4'))
        if (encoder) assert(encoder.closed, 'Must await child close before deleting its output')
        await config.beforeRemove?.(directory)
        calls.removed.push(directory)
      },
    },
    'node:os': { tmpdir: () => '/synthetic-temp' },
    'node:path': path,
    './filmroom-clip-export': rules,
  }, {
    process: { env: { FFMPEG_BIN: config.noBinary ? '' : '/synthetic-bin/ffmpeg' }, platform: config.platform || 'darwin', cwd: () => '/synthetic-app' },
    setTimeout: fakeTimeout, clearTimeout(timer) { timer.cleared = true },
  })
  const dependencies = {
    'next/server': { NextRequest, NextResponse },
    '@/lib/filmroom-supabase-server': auth,
    '@/lib/filmroom-clip-export': rules,
    '@/lib/filmroom-clip-render': render,
    '@aws-sdk/client-s3': {
      S3Client: class {
        constructor(options) { this.options = options; this.destroyed = false; calls.clients.push(this) }
        destroy() { this.destroyed = true }
      },
      GetObjectCommand: class { constructor(input) { this.input = input } },
    },
    '@aws-sdk/s3-request-presigner': {
      async getSignedUrl(client, command, options) {
        calls.signs.push({ client, input: plain(command.input), options: plain(options) })
        if (config.signError) throw new Error('SENSITIVE synthetic signed URL')
        return FRESH_URL
      },
    },
  }
  const globals = { process: { env } }
  return {
    rows, calls, render,
    download: load('app/api/filmroom/clips/[clipId]/download/route.ts', dependencies, globals),
    create: load('app/api/filmroom/clips/route.ts', dependencies, globals),
    edit: load('app/api/filmroom/clips/[clipId]/route.ts', dependencies, globals),
  }
}
function request(body, extra = {}) {
  return new NextRequest(`https://filmroom.example.test/api/filmroom/clips/${CLIP}/download`, {
    method: 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    ...extra,
  })
}
const params = clipId => ({ params: Promise.resolve({ clipId: clipId || CLIP }) })
async function denied(h, status, expected, req = request(), clipId) {
  const response = await h.download.POST(req, params(clipId))
  assert.equal(response.status, status)
  assert.match((await response.json()).error, expected)
  assert.match(response.headers.get('cache-control'), /private.*no-store/)
  assert.equal(h.calls.spawns.length, 0, 'Denied source must never reach encoder')
  assert.equal(h.calls.signs.length, 0, 'Denied source must never be signed')
  return response
}
function assertSlotReleased(h) {
  const release = h.render.acquireExportSlot(OWNER)
  release()
}

test('source parser accepts exact CDN, path-style and virtual-hosted R2 with configured prefix', () => {
  for (const source of [SOURCE, `${ENDPOINT}/${BUCKET}/${KEY}`, `${ENDPOINT.replace('https://', `https://${BUCKET}.`)}/${KEY}`]) {
    assert.equal(rules.clipSourceKey(source, GAME, ENDPOINT, BUCKET, CDN), KEY)
  }
  assert.equal(rules.clipSourceKey(`${CDN}/media/${KEY}`, GAME, ENDPOINT, BUCKET, `${CDN}/media/`), KEY)
  assert.equal(rules.clipSourceKey(`${CDN}/mediaX/${KEY}`, GAME, ENDPOINT, BUCKET, `${CDN}/media/`), null)
})

const badSources = [
  ['foreign game namespace', `${CDN}/games/${OTHER_GAME}/upload.mp4`],
  ['namespace prefix lookalike', `${CDN}/games/${GAME}-other/upload.mp4`],
  ['external origin', 'https://external.example.test/movie.mp4'],
  ['SSRF localhost', 'https://127.0.0.1/admin'],
  ['SSRF metadata', 'http://169.254.169.254/latest/meta-data'],
  ['SSRF local file', 'file:///etc/passwd'],
  ['SSRF data URL', 'data:video/mp4,example'],
  ['host suffix spoof', `${CDN}.evil.example/${KEY}`],
  ['userinfo', `${CDN.replace('https://', 'https://user:pass@')}/${KEY}`],
  ['nonstandard port', `${CDN}:8443/${KEY}`],
  ['plain HTTP', `${CDN.replace('https:', 'http:')}/${KEY}`],
  ['wrong bucket', `${ENDPOINT}/different-bucket/${KEY}`],
  ['encoded traversal', `${CDN}/games/${GAME}/x/%2e%2e/%2e%2e/${OTHER_GAME}/upload.mp4`],
  ['encoded slash traversal', `${CDN}/games/${GAME}/..%2F${OTHER_GAME}/upload.mp4`],
  ['encoded backslash', `${CDN}/games/${GAME}/x%5C..%5Csecret.mp4`],
  ['encoded NUL', `${CDN}/games/${GAME}/video%00.mp4`],
  ['invalid percent escape', `${CDN}/games/${GAME}/%zz.mp4`],
  ['duplicate slash', `${CDN}/games/${GAME}//upload.mp4`],
]
for (const [name, source] of badSources) {
  test(`source ${name} is rejected before provider access`, async () => {
    assert.equal(rules.clipSourceKey(source, GAME, ENDPOINT, BUCKET, CDN), null)
    const h = harness({ mutate(rows) { rows.games[0].video_url = source } })
    await denied(h, 422, /original video/)
  })
}

test('401 and cross-site requests fail without provider work', async () => {
  await denied(harness({ unauthenticated: true }), 401, /Unauthorized/)
  for (const headers of [{ origin: 'https://attacker.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    const h = harness()
    await denied(h, 403, /Film Room/, request(undefined, { headers }))
    assert.equal(h.calls.auth, 0)
  }
})

test('invalid clip UUID, missing clip, foreign owner, missing/foreign game, team mismatch are denied', async () => {
  await denied(harness(), 400, /Invalid clip/, request(), '../../secret')
  const cases = [
    rows => { rows.clips = [] },
    rows => { rows.clips[0].owner_id = FOREIGN },
    rows => { rows.games = [] },
    rows => { rows.games[0].owner_id = FOREIGN },
    rows => { rows.games[0].team_id = 'other-team' },
  ]
  for (const mutate of cases) {
    // Return the row even for mismatched filters to exercise explicit defense-in-depth checks.
    await denied(harness({ mutate, ignoreFilters: true }), 404, /not found/)
  }
})

test('saved nonfinite, unsafe, reversed, negative, fractional and too-long ranges are denied', async () => {
  for (const [start, end] of [[NaN, 5000], [0, Infinity], [-1, 5000], [1.5, 5000], [5000, 5000], [6000, 5000], [0, 300001], [0, Number.MAX_SAFE_INTEGER + 1], ['0', 1000]]) {
    const h = harness({ mutate(rows) { Object.assign(rows.clips[0], { start_time_ms: start, end_time_ms: end }) } })
    await denied(h, 400, /range|5 minutes/)
  }
})

test('missing video/config/legacy upload ledger produce explicit recoverable failures', async () => {
  await denied(harness({ mutate(rows) { rows.games[0].video_url = null } }), 409, /Upload the game video/)
  const config = await denied(harness({ env: { CLOUDFLARE_R2_SECRET_ACCESS_KEY: undefined } }), 503, /not configured/)
  assert.equal(config.headers.get('retry-after'), '15')
  await denied(harness({ mutate(rows) { rows.upload_sessions = [] } }), 409, /no verified completed upload/)
  await denied(harness({ dbError: 'upload_sessions' }), 503, /Could not verify/)
})

test('upload session must independently match owner, game, exact key, and complete state', async () => {
  for (const patch of [{ owner_id: FOREIGN }, { game_id: OTHER_GAME }, { r2_key: KEY + '-other' }, { status: 'uploading' }, { status: 'aborted' }]) {
    const h = harness({ ignoreFilters: true, mutate(rows) { Object.assign(rows.upload_sessions[0], patch) } })
    await denied(h, 409, /no verified completed upload/)
  }
})

test('owned completed upload works billing-off; malicious body ignored; stream headers and EOF disposal correct', async () => {
  const h = harness()
  const response = await h.download.POST(request({
    start_time_ms: 0, end_time_ms: 999999999, source: 'http://169.254.169.254/private',
    video_url: 'file:///etc/passwd', owner_id: FOREIGN, game_id: OTHER_GAME,
  }, { headers: { origin: 'https://filmroom.example.test' } }), params())
  assert.equal(response.status, 200)
  assert.equal(h.download.runtime, 'nodejs')
  assert.equal(h.download.maxDuration, 300)
  assert.equal(response.headers.get('content-type'), 'video/mp4')
  assert.equal(response.headers.get('content-length'), String(media.length))
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="Cafe-shot_00-00-01-00-00-05.mp4"')
  assert.equal(response.headers.get('x-clip-id'), CLIP)
  assert.equal(response.headers.get('x-clip-start-ms'), '1234')
  assert.equal(response.headers.get('x-clip-end-ms'), '5234')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.match(response.headers.get('cache-control'), /private.*no-store/)
  assert.equal(h.calls.removed.length, 0, 'Response return must not delete an unread output')
  assert.throws(() => h.render.acquireExportSlot(OWNER), error => error.status === 429)
  assert.equal(h.calls.signs.length, 1)
  assert.deepEqual(h.calls.signs[0].input, { Bucket: BUCKET, Key: KEY })
  assert.deepEqual(h.calls.signs[0].options, { expiresIn: 600 })
  assert(h.calls.clients[0].destroyed)
  const args = h.calls.spawns[0].args
  assert.equal(args[args.indexOf('-i') + 1], FRESH_URL)
  assert.equal(args[args.indexOf('-ss') + 1], '1.234')
  assert.equal(args[args.indexOf('-t') + 1], '4.000')
  for (const table of ['clips', 'games', 'upload_sessions']) {
    const query = h.calls.queries.find(query => query.table === table)
    assert(query.filters.some(([key, value]) => key === 'owner_id' && value === OWNER))
  }
  assert(!h.calls.queries.some(query => query.table === 'filmroom_video_assets'))
  assert.equal(h.calls.writes.length, 0)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), media)
  await tick()
  assert.equal(h.calls.removed.length, 1)
  assert(h.calls.streams[0].stream.destroyed)
  assert(h.calls.timers.every(timer => timer.cleared))
  assertSlotReleased(h)
})

test('stream cancellation disposes the unique output and releases concurrency slot', async () => {
  const h = harness()
  const response = await h.download.POST(request(), params())
  const reader = response.body.getReader()
  await reader.read()
  await reader.cancel()
  await tick()
  assert.equal(h.calls.removed.length, 1)
  assertSlotReleased(h)
})

test('EOF waits for delayed cleanup; the immediate next clip does not race into 429', async () => {
  const cleanupStarted = deferred()
  const allowCleanup = deferred()
  const h = harness({
    async beforeRemove() {
      cleanupStarted.resolve()
      await allowCleanup.promise
    },
  })
  const first = await h.download.POST(request(), params())
  assert.equal(first.status, 200)
  let completed = false
  const firstBytes = first.arrayBuffer().then(bytes => { completed = true; return bytes })
  await cleanupStarted.promise
  try {
    // A filesystem operation spans actual event-loop turns. EOF must not be
    // visible until cleanup has released this owner's export slot.
    await tick()
    assert.equal(completed, false, 'Reader must not observe EOF before cleanup finishes')
    assert.equal(h.calls.removed.length, 0)
    assert.throws(() => h.render.acquireExportSlot(OWNER), error => error.status === 429)
  } finally {
    allowCleanup.resolve()
  }
  assert.deepEqual(Buffer.from(await firstBytes), media)
  assert.equal(h.calls.removed.length, 1)

  // Deliberately no timer or setImmediate between consuming EOF and requesting
  // the next saved clip: this is the real sequential client helper's ordering.
  const next = await h.download.POST(request(), params())
  assert.equal(next.status, 200)
  assert.deepEqual(Buffer.from(await next.arrayBuffer()), media)
  assert.equal(h.calls.spawns.length, 2)
  assert.equal(h.calls.removed.length, 2)
  assert.equal(new Set(h.calls.removed).size, 2, 'Each output is cleaned exactly once')
  assertSlotReleased(h)
})

test('synchronous file-open failure disposes output and releases slot', async () => {
  const h = harness({ makeStream() { throw new Error('Synthetic file-open failure') } })
  const response = await h.download.POST(request(), params())
  assert.equal(response.status, 500)
  assert.equal(h.calls.removed.length, 1)
  assertSlotReleased(h)
})

test('request abort while streaming and read error both dispose and release', async () => {
  for (const mode of ['abort', 'read-error']) {
    const controller = new AbortController()
    const h = harness({ makeStream: () => new Readable({ read() {} }) })
    const response = await h.download.POST(request(undefined, { signal: controller.signal }), params())
    const reader = response.body.getReader()
    const pending = reader.read()
    if (mode === 'abort') controller.abort()
    else h.calls.streams[0].stream.destroy(new Error('Synthetic read error'))
    await assert.rejects(pending, /cancelled|read error/)
    await tick()
    assert.equal(h.calls.removed.length, 1)
    assertSlotReleased(h)
  }
})

test('delivery deadline destroys stalled stream and releases resources', async () => {
  const h = harness({ makeStream: () => new Readable({ read() {} }) })
  const response = await h.download.POST(request(), params())
  const pending = response.body.getReader().read()
  const timer = h.calls.timers.find(timer => timer.delay > 210000)
  assert(timer && timer.delay <= 285000)
  timer.fn()
  await assert.rejects(pending, /timed out/)
  await tick()
  assert.equal(h.calls.removed.length, 1)
  assertSlotReleased(h)
})

for (const [name, config, status, message] of [
  ['provider signing failure', { signError: true }, 500, /Could not prepare/],
  ['missing binary', { noBinary: true }, 503, /not configured/],
  ['spawn error', { spawnError: true }, 503, /could not start/],
  ['encoder nonzero exit', { exitCode: 1 }, 422, /Could not prepare/],
  ['filesystem failure', { statError: true }, 500, /Could not prepare/],
  ['short output', { size: 1023 }, 422, /range is not fully available/],
  ['zero frames', { frames: 0 }, 422, /range is not fully available/],
  ['output size cap reached', { size: rules.MAX_CLIP_BYTES }, 413, /too large/],
  ['past source EOF', { durationMs: 3000 }, 422, /range is not fully available/],
  ['overlong output', { durationMs: 5000 }, 422, /range is not fully available/],
  ['too few video frames', { frames: 60 }, 422, /range is not fully available/],
]) {
  test(`${name} returns bounded error and releases resources`, async () => {
    const h = harness(config)
    const response = await h.download.POST(request(), params())
    assert.equal(response.status, status)
    const body = await response.text()
    assert.match(body, message)
    assert(!body.includes('SENSITIVE') && !body.includes('signature='))
    assert.equal(h.calls.removed.length, h.calls.directories.length)
    assertSlotReleased(h)
    assert(h.calls.clients.every(client => client.destroyed))
  })
}

test('encode timeout kills the child, awaits exit, cleans output and releases slot', async () => {
  const h = harness({ encodeTimeout: true })
  const response = await h.download.POST(request(), params())
  assert.equal(response.status, 504)
  assert.deepEqual(h.calls.spawns[0].kills, ['SIGKILL'])
  assert.equal(h.calls.removed.length, 1)
  assertSlotReleased(h)
})

test('abort before encoding or during child execution settles without leaked files or slots', async () => {
  const already = new AbortController()
  already.abort()
  const before = harness()
  await denied(before, 499, /cancelled/, request(undefined, { signal: already.signal }))
  const controller = new AbortController()
  const during = harness({ stallEncoder: true, onSpawn() { controller.abort() } })
  const response = await during.download.POST(request(undefined, { signal: controller.signal }), params())
  assert.equal(response.status, 499)
  assert.deepEqual(during.calls.spawns[0].kills, ['SIGKILL'])
  assert.equal(during.calls.removed.length, 1)
  assertSlotReleased(during)
})

test('owner and per-instance slots reject overlap; release is idempotent', async () => {
  const h = harness()
  const first = h.render.acquireExportSlot(OWNER)
  const busy = await h.download.POST(request(), params())
  assert.equal(busy.status, 429)
  assert.equal(busy.headers.get('retry-after'), '15')
  assert.equal(h.calls.spawns.length, 0)
  const second = h.render.acquireExportSlot('second-owner')
  assert.throws(() => h.render.acquireExportSlot('third-owner'), error => error.status === 503)
  first(); first()
  const third = h.render.acquireExportSlot('third-owner')
  third(); second()
  assertSlotReleased(h)
  const occupied = harness()
  const otherOne = occupied.render.acquireExportSlot('other-one')
  const otherTwo = occupied.render.acquireExportSlot('other-two')
  const full = await occupied.download.POST(request(), params())
  assert.equal(full.status, 503)
  assert.equal(full.headers.get('retry-after'), '15')
  assert.equal(occupied.calls.signs.length, 0)
  otherOne(); otherTwo()
})

test('stale release callback cannot free a newer export by the same owner', () => {
  const h = harness()
  const releaseOld = h.render.acquireExportSlot(OWNER)
  releaseOld()
  const releaseNew = h.render.acquireExportSlot(OWNER)
  try {
    releaseOld()
    assert.throws(() => h.render.acquireExportSlot(OWNER), error => error.status === 429)
  } finally {
    releaseNew()
  }
  assertSlotReleased(h)
})

test('Linux uses the vendored encoder by default; explicit FFMPEG_BIN overrides it', async () => {
  for (const [noBinary, expected] of [
    [true, '/synthetic-app/vendor/filmroom-ffmpeg/ffmpeg'],
    [false, '/synthetic-bin/ffmpeg'],
  ]) {
    const h = harness({ platform: 'linux', noBinary })
    const response = await h.download.POST(request(), params())
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), media)
    assert.equal(h.calls.spawns[0].binary, expected)
    assert.equal(h.calls.removed.length, 1)
    assertSlotReleased(h)
  }
})

test('encoder uses accurate fractional seek, re-encode, bounded protocols/demuxers and no shell', async () => {
  const h = harness()
  const response = await h.download.POST(request(), params())
  await response.arrayBuffer()
  const { args, options } = h.calls.spawns[0]
  const value = flag => args[args.indexOf(flag) + 1]
  assert.equal(value('-ss'), '1.234')
  assert(args.indexOf('-ss') < args.indexOf('-i'))
  assert(args.includes('-accurate_seek'))
  assert.equal(value('-c:v'), 'libx264')
  assert.equal(value('-c:a'), 'aac')
  assert.equal(value('-protocol_whitelist'), 'https,tls,tcp')
  assert(!value('-format_whitelist').split(',').some(format => ['hls', 'concat', 'image2'].includes(format)))
  assert(!args.includes('-enable_drefs'), 'MOV external references remain disabled by default')
  assert(!args.includes('-shortest') && !args.includes('copy'))
  assert.equal(value('-map_metadata'), '-1')
  assert.equal(value('-map_chapters'), '-1')
  assert.equal(value('-movflags'), '+faststart')
  assert.equal(value('-rw_timeout'), '20000000')
  assert.equal(value('-tls_verify'), '1')
  assert.equal(value('-fs'), String(rules.MAX_CLIP_BYTES))
  assert(args.includes('0:a:0?'))
  assert.equal(options.shell, undefined)
  assert.deepEqual(options.stdio, ['ignore', 'pipe', 'ignore'])
})

const createBody = extra => ({ game_id: GAME, start_time_ms: 1234, end_time_ms: 5234,
  title: 'New clip', parent_shared: false, ...extra })

test('POST strict highlight true/false/default persists independently of private visibility', async () => {
  for (const value of [true, false, undefined]) {
    const h = harness()
    const body = createBody({ owner_id: FOREIGN, team_id: 'forged-team', ...(value === undefined ? {} : { is_highlight: value }) })
    const response = await h.create.POST(request(body))
    assert.equal(response.status, 201)
    const saved = await response.json()
    assert.equal(saved.is_highlight, value === true)
    assert.equal(saved.parent_shared, false)
    assert.equal(saved.owner_id, OWNER)
    assert.equal(saved.team_id, TEAM)
    assert.equal(saved.start_time_ms, 1234)
  }
})

test('POST/PATCH reject string/number/null/array/object highlight values before mutation', async () => {
  for (const value of ['true', 'false', 1, 0, null, [], {}]) {
    for (const mode of ['create', 'edit']) {
      const h = harness()
      const response = mode === 'create'
        ? await h.create.POST(request(createBody({ is_highlight: value })))
        : await h.edit.PATCH(request({ is_highlight: value }), params())
      assert.equal(response.status, 400, `${mode}: ${JSON.stringify(value)}`)
      assert.match((await response.json()).error, /boolean/)
      assert.equal(h.calls.writes.length, 0)
    }
  }
})

test('PATCH toggles highlights without changing visibility, source, times, owner, team or annotations', async () => {
  for (const value of [true, false]) {
    const h = harness()
    const original = plain(h.rows.clips[0])
    const response = await h.edit.PATCH(request({
      is_highlight: value, owner_id: FOREIGN, team_id: 'forged-team', game_id: OTHER_GAME,
    }), params())
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ...original, is_highlight: value })
    assert.deepEqual(h.calls.writes[0].values, { is_highlight: value })
    assert(h.calls.writes[0].filters.some(([column, owner]) => column === 'owner_id' && owner === OWNER))
  }
})

test('PATCH omitted highlight preserves existing true and false across edits', async () => {
  for (const value of [true, false]) {
    const h = harness({ mutate(rows) { rows.clips[0].is_highlight = value } })
    const response = await h.edit.PATCH(request({ title: 'Renamed', parent_shared: true }), params())
    assert.equal(response.status, 200)
    const saved = await response.json()
    assert.equal(saved.is_highlight, value)
    assert.equal(saved.parent_shared, true)
    assert.equal(saved.title, 'Renamed')
    assert(!Object.hasOwn(h.calls.writes[0].values, 'is_highlight'))
  }
})

test('POST/PATCH auth and owner guards prevent highlight writes for foreign accounts', async () => {
  const unauth = harness({ unauthenticated: true })
  assert.equal((await unauth.create.POST(request(createBody({ is_highlight: true })))).status, 401)
  assert.equal((await unauth.edit.PATCH(request({ is_highlight: false }), params())).status, 401)
  assert.equal(unauth.calls.writes.length, 0)
  const foreign = harness({ mutate(rows) { rows.games[0].owner_id = FOREIGN; rows.clips[0].owner_id = FOREIGN } })
  assert.equal((await foreign.create.POST(request(createBody({ is_highlight: true })))).status, 403)
  assert.equal((await foreign.edit.PATCH(request({ is_highlight: false }), params())).status, 403)
  assert.equal(foreign.calls.writes.length, 0)
})

test('PATCH rejects negative, fractional, nonfinite and reversed ranges without mutation', async () => {
  for (const patch of [{ start_time_ms: -1 }, { start_time_ms: 1.5 }, { start_time_ms: 'Infinity' }, { end_time_ms: 'NaN' }, { end_time_ms: 1 }]) {
    const h = harness()
    assert.equal((await h.edit.PATCH(request(patch), params())).status, 400)
    assert.equal(h.calls.writes.length, 0)
  }
})

test('POST rejects negative saved start times before DB insertion', async () => {
  const h = harness()
  const response = await h.create.POST(request(createBody({ start_time_ms: -1 })))
  assert.equal(response.status, 400)
  assert.equal(h.calls.writes.length, 0)
})

test('POST rejects finite-overflow JSON numeric input before DB insertion', async () => {
  const h = harness()
  const raw = `{"game_id":"${GAME}","start_time_ms":0,"end_time_ms":1e999}`
  const req = request(undefined, { body: raw, headers: { 'content-type': 'application/json' } })
  const response = await h.create.POST(req)
  assert.equal(response.status, 400)
  assert.equal(h.calls.writes.length, 0)
})
