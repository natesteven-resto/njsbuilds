// Real FFmpeg/HTTPS media acceptance; no account or production data.
// FFMPEG_BIN=/path/to/ffmpeg FFPROBE_BIN=/path/to/ffprobe node scripts/filmroom-clip-media-test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const cp = require('node:child_process')
const path = require('node:path')
const os = require('node:os')
const https = require('node:https')
const vm = require('node:vm')
const ts = require('typescript')
const repo = path.resolve(__dirname, '..')
const binary = process.env.FFMPEG_BIN || (process.platform === 'darwin' ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg')
const probeBinary = process.env.FFPROBE_BIN || (process.platform === 'darwin' ? '/opt/homebrew/bin/ffprobe' : 'ffprobe')
const output = process.env.FILMROOM_MEDIA_ARTIFACT_DIR || path.join(os.tmpdir(), 'filmroom-highlight-media-proof')
const passed = []
function check(value, name) { assert(value, name); passed.push(name); console.log('PASS ' + name) }
function run(args) { return cp.execFileSync(binary, ['-hide_banner','-loglevel','error','-nostdin','-y', ...args], { timeout:120000, maxBuffer:32*1024*1024 }) }
function probe(file) { return JSON.parse(cp.execFileSync(probeBinary, ['-v','error','-show_streams','-show_format','-of','json',file], {encoding:'utf8'})) }
function load(relative, customRequire, extra={}) {
  const exports = {}
  const code = ts.transpileModule(fs.readFileSync(path.join(repo,relative),'utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText
  vm.runInNewContext(code, {exports,require:customRequire||require,process:{env:{FFMPEG_BIN:binary},platform:process.platform,cwd:()=>repo},Buffer,URL,Set,DOMException,ReadableStream,AbortSignal,setTimeout,clearTimeout,console,...extra}, {filename:relative})
  return exports
}
const rules = load('lib/filmroom-clip-export.ts')
async function main() {
  await fsp.mkdir(output,{recursive:true})
  const temp = await fsp.mkdtemp(path.join(os.tmpdir(),'filmroom-media-test-'))
  const cert = path.join(temp,'certificate.pem'), key = path.join(temp,'key.pem')
  const config = path.join(temp,'openssl.cnf')
  await fsp.writeFile(config,'[req]\nprompt = no\ndistinguished_name = dn\nx509_extensions = v3\n[dn]\nCN = localhost\n[v3]\nsubjectAltName = DNS:localhost,IP:127.0.0.1\nbasicConstraints = critical,CA:TRUE\nkeyUsage = critical,digitalSignature,keyCertSign\n'.replace(/\\n/g,'\n'))
  cp.execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','1','-keyout',key,'-out',cert,'-config',config],{stdio:'ignore'})
  const timeline = path.join(temp,'timeline.mp4'), silent = path.join(temp,'silent.mp4'), large = path.join(temp,'large.mp4')
  const inputs = []
  for (const color of ['red','green','blue']) inputs.push('-f','lavfi','-i','color=c='+color+':s=640x360:r=30:d=3')
  for (const frequency of [440,880,1320]) inputs.push('-f','lavfi','-i','sine=frequency='+frequency+':sample_rate=48000:duration=3')
  run([...inputs,'-filter_complex','[0:v][3:a][1:v][4:a][2:v][5:a]concat=n=3:v=1:a=1[v][a]','-map','[v]','-map','[a]','-c:v','libx264','-preset','ultrafast','-g','300','-keyint_min','300','-sc_threshold','0','-c:a','aac','-movflags','+faststart',timeline])
  run(['-f','lavfi','-i','color=c=blue:s=640x360:r=30:d=4','-c:v','libx264','-preset','ultrafast','-movflags','+faststart',silent])
  console.log('Generating high-motion synthetic video for >4.5 MB response proof…')
  run(['-f','lavfi','-i','testsrc2=size=1920x1080:rate=30:duration=22','-c:v','libx264','-preset','ultrafast','-crf','16','-threads','2','-movflags','+faststart',large])
  const requests = [], spawned = [], directories = []
  const fixtures = {'/timeline.mp4':timeline,'/silent.mp4':silent,'/large.mp4':large}
  const server = https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(req,res)=>{
    const pathname = new URL(req.url,'https://localhost').pathname
    requests.push({pathname,range:req.headers.range||null})
    if(pathname==='/stall.mp4') return
    if(pathname==='/evil.mp4') {res.end('#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nhttps://127.0.0.1:'+server.address().port+'/private.ts\n#EXT-X-ENDLIST\n');return}
    const file=fixtures[pathname]
    if(!file){res.writeHead(404);res.end();return}
    const size=fs.statSync(file).size, range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
    const start=range?Number(range[1]):0, end=range&&range[2]?Math.min(size-1,Number(range[2])):size-1
    if(start>=size||end<start){res.writeHead(416);res.end();return}
    res.writeHead(range?206:200,{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1,...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})})
    const read=fs.createReadStream(file,{start,end});res.on('close',()=>read.destroy());read.pipe(res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base='https://127.0.0.1:'+server.address().port
  let diagnostic=''
  function renderer(shortDeadline=false, maximumBytes) {
    const localRules=maximumBytes?{...rules,MAX_CLIP_BYTES:maximumBytes}:rules
    return load('lib/filmroom-clip-render.ts', name=>{
      if(name==='./filmroom-clip-export')return localRules
      if(name==='node:fs/promises')return {...fsp,mkdtemp:async prefix=>{const dir=await fsp.mkdtemp(prefix);directories.push(dir);return dir}}
      if(name==='node:child_process')return {...cp,spawn(command,args,options){
        const actual=args.slice();actual.splice(actual.indexOf('-i'),0,'-ca_file',cert)
        const child=cp.spawn(command,actual,{...options,stdio:['ignore','pipe','pipe']})
        child.stderr.on('data',b=>{diagnostic=(diagnostic+b.toString()).slice(-2000)})
        spawned.push({pid:child.pid,args:args.slice()});return child
      }}
      return require(name)
    },shortDeadline?{setTimeout:(fn,delay)=>setTimeout(fn,delay===210000?180:delay)}:{})
  }
  const render=renderer()
  try {
    check(run(['-version']).toString().includes('ffmpeg version'),'Real local encoder available')
    const start=3133,end=6567,ac=new AbortController()
    const file=await render.renderClip(base+'/timeline.mp4',start,end,ac.signal)
    const details=probe(file.path),video=details.streams.find(s=>s.codec_type==='video'),audio=details.streams.find(s=>s.codec_type==='audio')
    const duration=Number(details.format.duration)
    check(Math.abs(duration-(end-start)/1000)<0.10,'Fractional non-keyframe clip has requested duration within one frame + AAC padding')
    check(video.codec_name==='h264'&&audio.codec_name==='aac','MP4 uses H.264 video and AAC audio')
    check(Number(video.start_time)===0&&Number(audio.start_time)===0,'Video and audio start at zero')
    const pixel=at=>[...run(['-ss',String(at),'-i',file.path,'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'])]
    const first=pixel(0),last=pixel(duration-0.12)
    check(first[1]>first[0]*2&&first[1]>first[2]*2,'IN discards red pre-roll before non-keyframe green scene')
    check(last[2]>last[0]*2&&last[2]>last[1]*2,'OUT includes expected blue end scene')
    function frequency(at){const pcm=run(['-ss',String(at),'-i',file.path,'-t','0.3','-vn','-ac','1','-ar','48000','-f','f32le','pipe:1']);let crossings=0;for(let p=4;p<pcm.length;p+=4)if((pcm.readFloatLE(p-4)<0)!==(pcm.readFloatLE(p)<0))crossings++;return crossings/(pcm.length/4/48000)/2}
    check(Math.abs(frequency(0.2)-880)<20,'Audio IN matches the green 880 Hz scene')
    check(Math.abs(frequency(duration-0.4)-1320)<20,'Audio OUT matches the blue 1320 Hz scene')
    await fsp.copyFile(file.path,path.join(output,'fractional-trim.mp4'))
    const bytes=await new Response(render.clipFileStream(file.path,file.cleanup,ac.signal,10000)).arrayBuffer()
    check(bytes.byteLength===file.size&&!fs.existsSync(file.path),'Normal streamed response has all bytes and cleans temporary output before EOF')
    const noAudio=await render.renderClip(base+'/silent.mp4',233,2277,ac.signal)
    check(probe(noAudio.path).streams.every(s=>s.codec_type!=='audio'),'Video without an audio track exports successfully')
    await noAudio.cleanup()
    await assert.rejects(render.renderClip(base+'/timeline.mp4',8500,10500,ac.signal),e=>e.status===422)
    check(true,'Range past source EOF is rejected rather than offering truncated MP4')
    await assert.rejects(render.renderClip(base+'/evil.mp4',0,1000,ac.signal))
    check(!requests.some(r=>r.pathname==='/private.ts'),'Playlist disguised as MP4 cannot trigger nested network fetch')
    const cancel=new AbortController(),pending=render.renderClip(base+'/stall.mp4',0,1000,cancel.signal)
    setTimeout(()=>cancel.abort(),150)
    await assert.rejects(pending,e=>e.name==='AbortError')
    check(true,'Cancellation terminates active encoder while network input is stalled')
    await assert.rejects(renderer(true).renderClip(base+'/stall.mp4',0,1000,ac.signal),e=>e.status===504)
    check(true,'Overall deadline terminates encoder (180 ms injected for production 210 s timer)')
    await assert.rejects(renderer(false,4096).renderClip(base+'/timeline.mp4',0,8000,ac.signal),e=>e.status===413||e.status===422)
    check(true,'Output byte ceiling rejects truncated output (4 KiB injected test ceiling)')
    const largeClip=await render.renderClip(base+'/large.mp4',133,21133,ac.signal)
    check(largeClip.size>4.5*1024*1024,'Real encoded MP4 exceeds 4.5 MiB')
    await fsp.copyFile(largeClip.path,path.join(output,'large-stream.mp4'))
    const streamed=await new Response(render.clipFileStream(largeClip.path,largeClip.cleanup,ac.signal,30000)).arrayBuffer()
    check(streamed.byteLength===largeClip.size&&!fs.existsSync(largeClip.path),'Large local streamed response is complete and cleaned (Vercel deployment still requires separate proof)')
    const cancelFile=await render.renderClip(base+'/silent.mp4',0,3000,ac.signal)
    const body=render.clipFileStream(cancelFile.path,cancelFile.cleanup,ac.signal,10000)
    await body.cancel()
    check(!fs.existsSync(cancelFile.path),'Cancelling response body removes temporary output')
    const timeoutFile=await render.renderClip(base+'/silent.mp4',0,3000,ac.signal)
    const timedBody=render.clipFileStream(timeoutFile.path,timeoutFile.cleanup,ac.signal,1)
    await new Promise(resolve=>setTimeout(resolve,1200))
    await timedBody.cancel().catch(()=>{})
    check(!fs.existsSync(timeoutFile.path),'Unread response timeout cleans temporary output')
    check(directories.every(dir=>!fs.existsSync(dir)),'All encoder temp directories removed after success/failure/cancel/timeout')
    check(spawned.every(child=>{try{process.kill(child.pid,0);return false}catch(e){return e.code==='ESRCH'}}),'No encoder child survives the test')
    check(spawned.every(child=>child.args.includes('-accurate_seek')&&child.args.includes('-tls_verify')&&child.args[child.args.indexOf('-tls_verify')+1]==='1'&&!child.args.includes('copy')),'Actual subprocesses use accurate seeking, TLS verification, and re-encoding')
    await fsp.writeFile(path.join(output,'media-report.json'),JSON.stringify({passed:passed.length,checks:passed,localEncoder:run(['-version']).toString().split('\n')[0],fractional:{start,end,duration,frames:video.nb_frames},largeBytes:streamed.byteLength,httpsRequests:requests.length,production:false},null,2))
    console.log('PASS '+passed.length+' media checks. Evidence: '+output)
  } catch(error){console.error('Synthetic encoder diagnostic: '+diagnostic);throw error}
  finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fsp.rm(temp,{recursive:true,force:true})}
}
main().catch(error=>{console.error(error);process.exitCode=1})
