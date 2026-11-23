// Real React + headless Chromium DOM tests of the source components/clip tile.
// No install, dev server, accounts, backend writes, or real downloads. Network and
// file-export boundaries are explicitly mocked; byte-level export tests are separate.
// Run: node scripts/filmroom-highlight-ui-test.cjs (CHROME_BIN may override Chrome).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const ts = require('typescript')

const repo = path.resolve(__dirname, '..')
const page = fs.readFileSync(path.join(repo, 'app/filmroom/game/[id]/page.tsx'), 'utf8')
const dialog = fs.readFileSync(path.join(repo, 'app/filmroom/components/SaveClipDialog.tsx'), 'utf8')
function region(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a)
  assert(a >= 0 && b > a, `Source region exists: ${start}`)
  return source.slice(a, b)
}
assert(dialog.indexOf('Mark as highlight') < dialog.indexOf('<Field label="Category">'), 'Highlight toggle follows title, before category')
assert.equal((dialog.match(/aria-pressed=\{form.is_highlight\}/g) || []).length, 1, 'One prominent highlight toggle')
assert(page.includes('highlights={highlights}'), 'Archive receives all game highlights, not filteredClips')

// Keep the exact card, callback, derived filters, and saved-tile JSX from the page.
// Only unrelated page/video/auth scaffolding is replaced with synthetic props.
const tileStart = page.indexOf('<section className="fr-tile flex flex-col flex-1 min-h-0" aria-label="Saved clips"')
assert(tileStart > 0)
const tile = page.slice(tileStart, page.indexOf('</section>', tileStart) + '</section>'.length)
const fixtureModule = `
import React, { useState, useRef, useCallback, useMemo } from 'react'
import { Play, Star, MessageSquare, Plus, Trash2, Loader2, Download, Pencil, Scissors, Maximize2, AlertCircle } from 'lucide-react'
import { CATEGORY_LABELS, CATEGORY_COLORS } from '@/types/filmroom'
import { msToTimecode, formatDuration } from '@/lib/filmroom-time'
import { ClipDownloadControls, useClipDownloads } from '@/app/filmroom/components/ClipDownloadControls'
const CommentThread = () => <div>Comment thread fixture</div>
${region(page, 'const ClipItem = React.memo(function ClipItem(', '// ─── Video URL Modal')}
export function SavedTile({initialClips}) {
 const [clips, setClips] = useState(initialClips)
 ${region(page, "  const [clipView, setClipView]", '  const [players, setPlayers]')}
 const players = [{id:'p1',number:7,name:'Player One'},{id:'p2',number:8,name:'Player Two'}]
 const game = { opponent:'Synthetic Game' }
 const clipsError = false, clipDeleteError = null, activeClipId = null
 const startPresentation = () => {}, retrySection = () => {}, setClipDeleteError = () => {}
 const toggleActiveClip = () => {}, beginEditClip = () => {}, deleteClip = () => {}, jumpToClip = () => {}, openAddToPlaylist = () => {}
 const sectionError = () => null
 ${region(page, '  const dismissable =', '\n  return (')}
 ${region(page, '  const toggleClipHighlight =', '  // Delete clip —')}
 ${region(page, '  const clipTags = useMemo', '  const matchingStats = useMemo')}
 return (${tile})
}
`
const fixtureName = path.join(repo, '__filmroom-highlight-fixture.tsx')
const entryName = path.join(repo, '__filmroom-highlight-test.tsx')
const mocks = {
  '@/lib/filmroom-clip-download': 'exports.downloadClips=(...args)=>window.__downloadClips(...args)',
  './CustomClipTags': 'exports.CustomClipTags=()=>null',
  './ClipBuilder': 'exports.MIN_CLIP_MS=500',
}
const entry = `
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SavedTile } from './__filmroom-highlight-fixture'
import { SaveClipDialog } from '@/app/filmroom/components/SaveClipDialog'
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const results = []
const assert = (value, name) => { if (!value) throw new Error(name); results.push(name) }
const equal = (actual, expected, name) => assert(JSON.stringify(actual) === JSON.stringify(expected), name + ' :: ' + JSON.stringify(actual))
const q = selector => document.querySelector(selector)
const qa = selector => [...document.querySelectorAll(selector)]
const named = text => qa('button').find(el => el.getAttribute('aria-label') === text || el.textContent.trim() === text)
const text = () => document.body.textContent
const click = async element => { if(!element) throw new Error('Missing click target'); await act(async()=>element.click()) }
const select = async (name,value) => { await act(async()=>{const el=q('select[aria-label="'+name+'"]'); el.value=value; el.dispatchEvent(new Event('change',{bubbles:true}))}) }
const deferred = () => { let resolve,reject; const promise=new Promise((yes,no)=>{resolve=yes;reject=no}); return {promise,resolve,reject} }
const p1={id:'p1',number:7,name:'Player One'},p2={id:'p2',number:8,name:'Player Two'}
const clip=(id,title,highlight,category,tags,player,shared=true)=>({id,title,is_highlight:highlight,category,tags,players:[player],parent_shared:shared,game_id:'game',team_id:'team',start_time_ms:1000,end_time_ms:5000,drawing_data:null})
const clips=[clip('c1','Private fast break',true,'offense',['fast'],p1,false),clip('c2','Help defense',true,'defense',['help'],p2),clip('c3','Ordinary offense',false,'offense',['fast'],p1),clip('c4','Transition play',false,'transition',['fast'],p2)]
const requests=[],downloads=[]
window.fetch=(url,options)=>{const pending=deferred(); requests.push({url,options,...pending});return pending.promise}
window.__downloadClips=(selection,options)=>{const pending=deferred();options.signal.addEventListener('abort',()=>pending.reject(new DOMException('Aborted','AbortError')),{once:true});downloads.push({selection,options,...pending});return pending.promise}
const respond=async(request,body,status=200)=>{await act(async()=>request.resolve({ok:status>=200&&status<300,status,json:async()=>body}))}
const root=createRoot(q('#root'))
let mountKey=0
const mount=async(component)=>{await act(async()=>root.render(<React.Fragment key={++mountKey}>{component}</React.Fragment>))}
const ready=()=>downloads.at(-1)
const archiveButton=()=>qa('button').find(el=>el.getAttribute('aria-label')?.startsWith('Download all '))
const visibleClips=()=>qa('button[aria-label^="Select clip:"]').map(el=>el.textContent.trim())
async function run(){
 await mount(<SavedTile initialClips={clips}/>)
 equal(visibleClips().length,4,'All clips initially visible')
 assert(named('All clips (4)')?.getAttribute('aria-pressed')==='true','All-clips count and accessible pressed state')
 await click(named('Highlights (2)'))
 equal(visibleClips(),['Private fast break','Help defense'],'Highlights-only view')
 await select('Filter clips by tag','fast')
 equal(visibleClips(),['Private fast break'],'Highlight and tag filters combine')
 await select('Filter clips by category','defense')
 assert(text().includes('No highlights match these filters.'),'Clear zero-match state')
 await click(named('Clear filters'))
 equal(visibleClips().length,2,'Clear filters retains highlights view')
 await select('Filter clips by player','p2')
 equal(visibleClips(),['Help defense'],'Highlight and player filters combine')
 await click(named('All clips (4)'))
 equal(visibleClips(),['Help defense','Transition play'],'Changing view retains player filter')
 const batch=archiveButton()
 await act(async()=>{batch.click();batch.click()})
 equal(downloads.length,1,'Synchronous lock rejects rapid duplicate download clicks')
 equal(ready().selection.map(c=>c.id),['c1','c2'],'ZIP includes all highlights independent of player/view filters')
 assert(ready().options.archive===true,'Batch explicitly requests ZIP')
 assert(text().includes('Preparing clip 1 of 2')&&text().includes('0 of 2 clips ready'),'Initial progress uses actual completed count')
 assert(qa('button[aria-label^="Download clip:"]').every(el=>el.disabled),'Single downloads locked during batch')
 await act(async()=>ready().options.onProgress({completed:1,total:2,title:'Help defense',phase:'preparing'}))
 assert(text().includes('Preparing clip 2 of 2')&&text().includes('1 of 2 clips ready'),'Progress advances from helper callback, not selection size')
 await act(async()=>ready().options.onProgress({completed:1,total:2,title:'Help defense',phase:'downloading'}))
 assert(text().includes('Downloading clip 2 of 2'),'Download phase visible')
 await click(named('Highlights (2)'))
 assert(q('[aria-label="Clip download progress"]'),'Changing filters does not unmount download progress')
 await act(async()=>ready().options.onProgress({completed:2,total:2,title:'Synthetic Game',phase:'packing'}))
 assert(text().includes('Packing highlight ZIP'),'Packing phase visible')
 await act(async()=>ready().reject(new Error('Synthetic export failure')))
 assert(q('[role="alert"]')?.textContent.includes('Synthetic export failure'),'Export failure is visible')
 assert(!text().includes('Download ready.'),'No success claim after failed export')
 await click(archiveButton())
 const canceled=ready()
 await click(named('Cancel download'))
 assert(canceled.options.signal.aborted,'Cancel aborts export signal')
 assert(text().includes('Download canceled.')&&!q('[aria-label="Clip download progress"]'),'Cancellation settles without success claim')
 assert(!archiveButton().disabled,'Download lock released after cancel')

 await mount(<SavedTile initialClips={[clips[0],clips[2]]}/>)
 await click(archiveButton())
 assert(ready().selection.length===1&&ready().options.archive===true,'A single highlight still exports ZIP')
 await act(async()=>ready().resolve())
 assert(text().includes('Download ready.'),'Success shown only after resolved export')
 await click(named('Download clip: Ordinary offense'))
 equal(ready().selection.map(c=>c.id),['c3'],'Single-clip button exports only selected clip')
 assert(!ready().options.archive,'Single-clip export leaves MP4 mode enabled')
 const unmountedDownload=ready()
 await mount(<SavedTile initialClips={[clips[0],clips[2]]}/>)
 assert(unmountedDownload.options.signal.aborted,'Unmount aborts active download')
 assert(!text().includes('Download ready.'),'Unmounted work cannot publish stale completion')

 let star=named('Mark Ordinary offense as highlight')
 await act(async()=>{star.click();star.click()})
 equal(requests.length,1,'Synchronous star lock rejects duplicate PATCH')
 equal(JSON.parse(requests[0].options.body),{is_highlight:true},'Highlight PATCH changes only highlight, never visibility')
 assert(requests[0].options.method==='PATCH'&&requests[0].url.endsWith('/c3'),'Highlight change persisted to clip PATCH route')
 assert(star.disabled&&star.getAttribute('aria-pressed')==='false','Pending star stays at persisted value')
 await respond(requests[0],{error:'Synthetic permission failure'},403)
 assert(named('Mark Ordinary offense as highlight')?.getAttribute('aria-pressed')==='false','HTTP failure leaves highlight unchanged')
 assert(text().includes('Synthetic permission failure'),'Highlight HTTP error visible')
 await click(named('Mark Ordinary offense as highlight'))
 await respond(requests[1],{id:'c3'})
 assert(text().includes('did not confirm'),'Malformed success response is not treated as persisted change')
 await click(named('Mark Ordinary offense as highlight'))
 await respond(requests[2],{id:'c3',is_highlight:true})
 assert(named('Remove Ordinary offense from highlights')?.getAttribute('aria-pressed')==='true','Star updates only after confirmed success')
 assert(text().includes('#7 Player One')&&text().includes('Private'),'PATCH response without joins preserves players and visibility')
 await click(named('Highlights (2)'))
 await click(named('Remove Ordinary offense from highlights'))
 assert(visibleClips().includes('Ordinary offense'),'Pending unstar remains visible in highlights')
 await respond(requests[3],{id:'c3',is_highlight:false})
 equal(visibleClips(),['Private fast break'],'Successful unstar removes row from highlight view')
 await click(named('Remove Private fast break from highlights'))
 await respond(requests[4],{id:'c1',is_highlight:false})
 assert(text().includes('No highlights yet'),'Last unstar gives helpful no-highlights state')
 assert(archiveButton().disabled,'No-highlight archive disabled')
 await click(named('View all clips'))
 equal(visibleClips().length,2,'View all clips recovers from empty highlights')

 let leaked=0
 const leak=()=>leaked++
 window.addEventListener('keydown',leak)
 await act(async()=>{
  for(const element of [named('Mark Private fast break as highlight'),named('Download clip: Private fast break'),named('All clips (2)'),archiveButton()])
   for(const key of ['s',' ','ArrowRight']) element.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))
 })
 equal(leaked,0,'Card, view, and download keyboard events do not reach playback hotkeys')
 window.removeEventListener('keydown',leak)

 const saves=[],onSave=value=>saves.push(value)
 await mount(<SaveClipDialog gameId="game" teamId="team" startMs={1000} endMs={5000} players={[p1]} videoDurationMs={20000} onClose={()=>{}} onSave={onSave}/>)
 const highlight=named('Mark as highlight'),category=named('Offense')
 assert(!!(highlight.compareDocumentPosition(category)&Node.DOCUMENT_POSITION_FOLLOWING),'Highlight control precedes category in real DOM')
 assert(highlight.getBoundingClientRect().bottom<document.documentElement.clientHeight,'Highlight visible immediately at 390px without scrolling')
 await click(highlight)
 assert(named('Shared with viewers').getAttribute('aria-pressed')==='true','Marking highlight keeps shared visibility')
 await click(named('Private · only me'))
 assert(named('Marked as highlight').getAttribute('aria-pressed')==='true','Changing visibility keeps highlight status')
 await act(async()=>q('form').requestSubmit())
 const saveRequest=requests.at(-1),savedBody=JSON.parse(saveRequest.options.body)
 assert(saveRequest.options.method==='POST'&&savedBody.is_highlight===true&&savedBody.parent_shared===false,'New save persists private highlight independently')
 await respond(saveRequest,{id:'new',...savedBody})
 assert(saves.length===1,'New clip save callback fires after server success')
 await mount(<SaveClipDialog existingClip={clips[0]} gameId="game" teamId="team" startMs={1000} endMs={5000} players={[p1]} videoDurationMs={20000} onClose={()=>{}} onSave={onSave}/>)
 await click(named('Marked as highlight'))
 assert(named('Private · only me').getAttribute('aria-pressed')==='true','Editing highlight preserves private visibility')
 await act(async()=>q('form').requestSubmit())
 const editRequest=requests.at(-1),editBody=JSON.parse(editRequest.options.body)
 assert(editRequest.options.method==='PATCH'&&editBody.is_highlight===false&&editBody.parent_shared===false,'Edit save persists unstar and private state')
 await respond(editRequest,{id:'c1',...editBody})
 assert(saves.at(-1).players[0].id==='p1','Edit save preserves joined player metadata')

 const longClip={...clips[0],title:'Outstanding closeout and transition finish with a long descriptive title for review'}
 await mount(<SavedTile initialClips={[longClip,clips[2]]}/>)
 const checkLayout=width=>{
  q('#root').style.width=width+'px'
  const tile=q('[aria-label="Saved clips"]')
  assert(tile.scrollWidth<=tile.clientWidth+1,width+'px tile has no horizontal overflow')
  for(const button of qa('#saved-clip-list button')){
   const r=button.getBoundingClientRect(),card=button.closest('.rounded-xl').getBoundingClientRect()
   assert(r.left>=card.left-1&&r.right<=card.right+1,width+'px action stays inside card: '+button.getAttribute('aria-label'))
   assert(button.scrollWidth<=button.clientWidth+1,width+'px action text fits: '+button.getAttribute('aria-label'))
   if(!button.getAttribute('aria-label')?.startsWith('Select clip:')) assert(r.width>=43&&r.height>=43,width+'px action has 44px tap target')
  }
 }
 checkLayout(366)
 checkLayout(320)
 q('#root').style.width='366px'
 assert(window.innerWidth===390,'Real iframe viewport is 390px')
 window.parent.postMessage({type:'filmroom-result',ok:true,results},'*')
}
run().catch(error=>window.parent.postMessage({type:'filmroom-result',ok:false,error:error.stack,results},'*'))
`

// Tiny CJS bundle of the installed React/runtime and real source. No build-time
// transform substitutes hooks or event handlers; Chromium runs React itself.
const virtual = new Map([[fixtureName, fixtureModule], [entryName, entry]])
const modules = [], ids = new Map()
function addModule(filename, source) {
  if (ids.has(filename)) return ids.get(filename)
  const id = modules.length
  ids.set(filename, id); modules.push('')
  let code = source ?? virtual.get(filename) ?? fs.readFileSync(filename, 'utf8')
  if (/\.tsx?$/.test(filename)) code = ts.transpileModule(code, { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  code = code.replace(/require\((['"])([^'"]+)\1\)/g, (match, quote, request) => {
    if (mocks[request]) return `__require(${addModule('mock:' + request, mocks[request])})`
    let resolved
    if (request.startsWith('@/') || request.startsWith('.')) {
      const base = request.startsWith('@/') ? path.join(repo, request.slice(2)) : path.resolve(path.dirname(filename), request)
      resolved = ['', '.ts', '.tsx', '.js', '/index.js'].map(ext => base + ext).find(file => virtual.has(file) || fs.existsSync(file) && fs.statSync(file).isFile())
    }
    resolved ??= require.resolve(request, { paths: [path.dirname(filename), repo] })
    return `__require(${addModule(resolved)})`
  })
  modules[id] = `function(module,exports,__require){${code}\n}`
  return id
}

;(async () => {
  const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  assert(fs.existsSync(chrome), 'Chromium unavailable; set CHROME_BIN to run the real DOM checks')
  const entryId = addModule(entryName)
  const bundle = `(function(){const process={env:{NODE_ENV:'development'}};const modules=[${modules.join(',')}],cache={};function __require(id){if(cache[id])return cache[id].exports;const module=cache[id]={exports:{}};modules[id](module,module.exports,__require);return module.exports}__require(${entryId})})()`
  const postcss = require('postcss')
  const styleInput = '@import "tailwindcss" source(none);\n' + [
    'app/filmroom/components/SaveClipDialog.tsx', 'app/filmroom/components/ClipDownloadControls.tsx', 'app/filmroom/game/[id]/page.tsx',
  ].map(file => '@source "' + path.join(repo, file) + '";').join('\n') + '\n' + fs.readFileSync(path.join(repo, 'app/filmroom/filmroom.css'), 'utf8')
  const css = (await postcss([require('@tailwindcss/postcss')({ base: repo })]).process(styleInput, { from: path.join(repo, '__filmroom-ui-test.css') })).css
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'filmroom-highlight-ui-'))
  const inner = '<!doctype html><html><head><meta charset="utf-8"><style>' + css + 'body{margin:0;background:#141412;color:#eee9df;font-family:Arial,sans-serif;padding:12px}#root{width:366px}</style></head><body class="cs"><div id="root"></div><script src="bundle.js"></script></body></html>'
  fs.writeFileSync(path.join(temp, 'bundle.js'), bundle)
  fs.writeFileSync(path.join(temp, 'frame.html'), inner)
  fs.writeFileSync(path.join(temp, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#141412}iframe{border:0;display:block}</style></head><body><iframe src="frame.html" width="390" height="1200"></iframe><pre id="result">PENDING</pre><script>window.addEventListener("message",event=>{if(event.data?.type==="filmroom-result")document.querySelector("#result").textContent=JSON.stringify(event.data)})</script></body></html>')
  const run = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--disable-background-networking', '--user-data-dir=' + path.join(temp, 'profile'), '--window-size=500,1250', '--virtual-time-budget=15000', '--dump-dom', '--screenshot=' + path.join(temp, 'ui.png'), pathToFileURL(path.join(temp, 'index.html')).href], { encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 * 1024 })
  fs.writeFileSync(path.join(temp, 'chrome.log'), run.stderr || '')
  fs.writeFileSync(path.join(temp, 'dom.html'), run.stdout || '')
  fs.rmSync(path.join(temp, 'profile'), { recursive: true, force: true })
  if (run.error) throw run.error
  const raw = run.stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1]
  assert(raw && raw !== 'PENDING', `Browser did not finish; inspect ${temp}/chrome.log and dom.html`)
  const report = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
  fs.writeFileSync(path.join(temp, 'result.json'), JSON.stringify(report, null, 2))
  for (const name of report.results) console.log('PASS ' + name)
  console.log(`Artifacts: ${temp}`)
  assert(report.ok, report.error)
  console.log(`PASS ${report.results.length} real Chromium/React DOM assertions + source contracts (mock API/export boundaries)`)
})().catch(error => { console.error(error); process.exitCode = 1 })
