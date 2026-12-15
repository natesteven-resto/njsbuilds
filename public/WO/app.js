'use strict';
(()=>{
const data=window.WORKOUT, $=id=>document.getElementById(id), video=$('demo'), diagram=$('diagram'), focusEl=$('focus');
const MODES={
 video:{list:data.exercises,title:'Daily movement',eyebrow:'YOUR DAILY PRACTICE'},
 lift:{list:data.lifting_workout.exercises,title:'Rack & cable strength',eyebrow:'KNEE & BACK FRIENDLY LIFTING'},
 legs:{list:data.partner_workouts.legs.exercises,title:'Partner: legs & vertical',eyebrow:'TAKE TURNS · JUMP POWER',partner:true},
 upper:{list:data.partner_workouts.upper.exercises,title:'Partner: upper body',eyebrow:'TAKE TURNS · UPPER-BODY STRENGTH',partner:true}
};
const isStrength=e=>e.section==='Strength'||e.section==='Partner', isDiagram=e=>/\.svg$/i.test(e.clip);
let names=data.partner_workouts.partners.slice();
const partnerMode=()=>!!MODES[mode].partner;
const whoName=s=>s&&s.who!=null?names[s.who]:'';
// A step is one timed block of work: a whole movement, or one set of a lift.
let mode='video', exercises=[], steps=[], index=0, phase='work', remaining=60, running=false, deadline=0, restSeconds=10, soundOn=true, wakeLock=null, wakePending=false, lastSecond=null, audio=null;
try {
 const saved=localStorage.getItem('dailyMovementRest');if(saved!==null&&Number.isFinite(+saved))restSeconds=Math.min(300,Math.max(0,Math.round(+saved)));
 const m=localStorage.getItem('woMode');if(m&&MODES[m])mode=m;else if(m==='partner')mode='legs';
 const n=JSON.parse(localStorage.getItem('woNames')||'null');if(Array.isArray(n)&&n.length===2)names=n.map((x,i)=>String(x||'').trim().slice(0,20)||names[i]);
 soundOn=localStorage.getItem('woSound')!=='off';
} catch {}
{const h=location.hash.slice(1);if(MODES[h])mode=h;else if(h==='partner')mode='legs';}
$('rest').value=restSeconds;
const fmt=n=>`${Math.floor(Math.max(0,Math.ceil(n))/60)}:${String(Math.max(0,Math.ceil(n))%60).padStart(2,'0')}`;
const mins=n=>{const m=Math.round(n/60);return `${m} minute${m===1?'':'s'}`;};

/* ---------- countdown sound (Web Audio, no files needed) ---------- */
function ensureAudio(){
 if(!audio){const C=window.AudioContext||window.webkitAudioContext;if(!C)return;try{audio=new C();}catch{return;}}
 if(audio.state==='suspended')audio.resume().catch(()=>{});
}
function tone(freq,len,vol,type){
 if(!soundOn||!audio||audio.state!=='running')return;
 const t=audio.currentTime, o=audio.createOscillator(), g=audio.createGain();
 o.type=type;o.frequency.value=freq;g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+0.005);g.gain.exponentialRampToValueAtTime(0.0001,t+len);
 o.connect(g).connect(audio.destination);o.start(t);o.stop(t+len+0.02);
}
// Clock-style tick/tock for the last five seconds, a two-note chime when the period ends.
const tick5=s=>tone(s%2?1250:950,0.07,0.5,'triangle');
const chime=()=>{tone(880,0.35,0.45,'sine');setTimeout(()=>tone(1320,0.5,0.4,'sine'),160);};
function drawSound(){$('sound').textContent=`${soundOn?'🔔':'🔕'} Countdown sound: ${soundOn?'On':'Off'}`;$('sound').setAttribute('aria-pressed',String(soundOn));}

/* ---------- workout building ---------- */
function build(){
 exercises=MODES[mode].list;steps=[];
 const people=partnerMode()?[0,1]:[null];
 exercises.forEach((ex,ei)=>{const sets=isStrength(ex)?ex.sets||1:1;for(let set=1;set<=sets;set++)for(const who of people)steps.push({ex,ei,set,sets,who,work:ex.work_duration_seconds||60});});
}
// Rest after a step: between sets it is the lift's own set rest; between exercises it is the
// website transition, stretched to the next lift's setup time when it needs equipment changes.
function restAfter(i){const a=steps[i],b=steps[i+1];if(!b)return 0;if(a.ex===b.ex)return a.ex.swap_seconds??a.ex.set_rest_seconds??restSeconds;return Math.max(restSeconds,b.ex.setup_seconds||0);}
const totalWork=()=>steps.reduce((t,s)=>t+s.work,0);
const totalTime=()=>steps.reduce((t,s,i)=>t+s.work+restAfter(i),0);
const unit=()=>partnerMode()?'round':'set';
const stepLabel=s=>(s.who!=null?`${whoName(s)}: `:'')+(s.sets>1?`${s.ex.name}, ${unit()} ${s.set} of ${s.sets}`:s.ex.name);
const cueFor=s=>s.ex.cues&&s.who!=null?s.ex.cues[s.who===0?'adult':'kid']:'';
const workLabel=s=>isStrength(s.ex)?`${s.ex.repetitions}, steady pace.`:'One minute of work.';
function announce(s){$('status').textContent=s;}

/* ---------- wake lock ---------- */
async function releaseWake(){if(wakeLock){const old=wakeLock;wakeLock=null;try{await old.release();}catch{}}}
async function acquireWake(){
 if(!running||document.visibilityState!=='visible'||wakeLock||wakePending)return;
 if(!('wakeLock' in navigator)){ $('wake').textContent='Screen wake lock not supported here';return; }
 wakePending=true;
 try {const lock=await navigator.wakeLock.request('screen');if(!running||document.visibilityState!=='visible'){await lock.release();return;}wakeLock=lock;$('wake').textContent='Screen kept awake';lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;$('wake').textContent='Screen wake lock released';});}
 catch{$('wake').textContent='Screen wake lock unavailable in this browser';}finally{wakePending=false;}
}

/* ---------- media and drawing ---------- */
function play(){if(isDiagram(steps[index].ex))return;const promise=video.play();if(promise)promise.catch(error=>{if(error.name==='AbortError')return;if(running){pause();announce('Playback could not start. Press Start to retry.');}});}
function media(){
 const ex=steps[index].ex, svg=isDiagram(ex);$('mediaError').hidden=true;
 video.hidden=svg;diagram.hidden=!svg;
 if(svg){video.pause();if(diagram.getAttribute('src')!==ex.clip)diagram.src=ex.clip;diagram.alt=`Animated diagram: ${ex.name}`;return;}
 if(video.getAttribute('src')!==ex.clip){video.src=ex.clip;video.poster=ex.thumbnail;video.load();}
 if(running)play();
}
function subtitle(e){return e.section==='Partner'?`${e.sets} rounds each · ${e.repetitions}`:isStrength(e)?`${e.sets} × ${e.repetitions}`:'1 min';}
function draw(){
 const step=steps[index], ex=step.ex, strength=isStrength(ex), next=steps[index+1], M=MODES[mode];
 document.title=`${M.title} • Workout`;$('title').textContent=M.title;$('eyebrow').textContent=M.eyebrow;
 for(const b of document.querySelectorAll('.mode'))b.setAttribute('aria-checked',String(b.dataset.mode===mode));
 $('name').textContent=phase==='done'?'Workout complete':ex.name;
 const P=partnerMode(), U=unit(), cur=phase==='rest'&&next?next:step;
 const after=phase==='rest'?steps[index+2]:next;
 $('upNext').textContent=phase==='done'?'':after?`Next: ${P?`${whoName(after)} · `:''}${after.ex===cur.ex?(P&&after.set===cur.set?after.ex.name:`${U} ${after.set} of ${after.sets}`):after.ex.name}`:'Last one — finish strong';
 $('counter').textContent=`${String(step.ei+1).padStart(2,'0')} / ${exercises.length}`+(step.sets>1?` · ${U.toUpperCase()} ${step.set}/${step.sets}`:'');
 $('phase').textContent=phase==='done'?'SESSION FINISHED':phase==='rest'?(P&&next&&next.ex===ex?'SWITCH':next&&next.ex===ex?'REST BETWEEN SETS':'TRANSITION / REST'):strength?`${U.toUpperCase()} ${step.set} OF ${step.sets} · ${String(ex.repetitions).toUpperCase()}`:running?'MOVE AT YOUR PACE':'READY / PAUSED';
 $('who').hidden=!P||phase==='done';$('who').textContent=`${whoName(cur)}${phase==='rest'?' is up next':'’s turn'}`;$('who').dataset.who=cur.who??'';
 $('gear').hidden=phase==='done'||!strength;$('gear').textContent=strength?`Uses: ${cur.ex.equipment.join(' · ')}`:'';
 $('cue').hidden=!P||phase==='done';$('cue').textContent=P?cueFor(cur):'';
 $('names').hidden=!P;
 $('form').textContent=ex.form_instructions.join(' ')+(ex.cues?` ${names[0]}: ${ex.cues.adult} ${names[1]}: ${ex.cues.kid}`:'');
 $('formSource').textContent=strength?`Equipment: ${ex.equipment.join(', ')}. General guidance, not medical advice.`:'Observed technique, not spoken coaching.';
 $('notesSummary').textContent=P?'Why this one, and safety':strength?'Knee and back notes':'What the video doesn’t specify';
 $('notes').replaceChildren(...ex.confidence_notes.map(n=>{let li=document.createElement('li');li.textContent=n;return li;}));
 $('restOverlay').hidden=phase!=='rest';
 $('restTitle').textContent=P&&next?(next.ex===ex?'SWITCH':'NEXT EXERCISE'):next&&next.ex===ex?'REST BETWEEN SETS':'TRANSITION / REST';
 $('nextName').textContent=next?(P?`${whoName(next)} · ${next.ex.name}`:next.sets>1?`${next.ex.name} · set ${next.set} of ${next.sets}`:next.ex.name):'';
 $('restNote').textContent=next&&isStrength(next.ex)?(next.ex===ex?(P?`${U} ${next.set} of ${next.sets} · ${next.ex.repetitions}`:`Then ${next.ex.repetitions}`):`Set up: ${next.ex.equipment.join(', ')}`):'Website setting — not a video instruction';
 $('restHelp').innerHTML=P?'Minimum between exercises. Turns switch with a 15 s swap; your rest is your partner’s turn.':mode==='lift'?'Minimum between lifts; each lift gets at least 45 s to set up. Rest between sets is 50 s.':'Between exercises only.<br><strong>Website setting, not a video instruction.</strong>';
 $('start').disabled=running||phase==='done';$('start').textContent=remaining<step.work&&phase==='work'?'Resume':'Start';$('pause').disabled=!running;
 $('previous').disabled=index===0&&phase!=='done';$('next').disabled=phase==='done';
 $('next').textContent=strength&&phase==='work'?(P?'Turn done →':'Set done →'):'Next →';
 $('total').textContent=fmt(totalTime());
 $('summary').textContent=P?`${exercises.length} exercises · ${names[0]} and ${names[1]} take turns · Kettlebell and rack`:mode==='lift'?`${exercises.length} lifts · 3 sets each · Kettlebell, rack, bench and cable`:`${exercises.length} movements · ${mins(totalWork())} of work · No equipment`;
 $('queueCount').textContent=phase==='done'?'Complete':`${exercises.length-1-step.ei} remaining`;
 $('upcoming').replaceChildren(...exercises.map((e,i)=>{
  const li=document.createElement('li'), passed=i<step.ei||phase==='done';li.className=passed?'done':i===step.ei?'current':'';
  const num=document.createElement('span');num.className='order';num.textContent=String(i+1).padStart(2,'0');
  const img=document.createElement('img');img.src=e.thumbnail;img.alt='';img.loading='lazy';
  const txt=document.createElement('div'), title=document.createElement('strong'), sub=document.createElement('small');
  title.textContent=e.name;sub.textContent=passed?'Passed':i===step.ei?`Current · ${subtitle(e)}`:subtitle(e);
  txt.append(title,sub);li.append(num,img,txt);return li;}));
 updateTime();
}
function updateTime(){
 $('timer').textContent=fmt(remaining);$('timer').setAttribute('aria-label',`${Math.ceil(remaining)} seconds remaining`);
 $('timer').classList.toggle('final',running&&remaining>0&&remaining<=5);
 const total=totalWork(), before=steps.slice(0,index).reduce((t,s)=>t+s.work,0), cur=steps[index].work;
 const workDone=phase==='done'?total:before+(phase==='rest'?cur:cur-remaining);
 $('progress').style.width=`${Math.max(0,Math.min(100,workDone/total*100))}%`;
}

/* ---------- timing ---------- */
function finish(){running=false;phase='done';remaining=0;video.pause();releaseWake();announce(`Workout complete. ${exercises.length} exercises finished.`);draw();}
function advance(){
 if(phase==='work'){
  if(index===steps.length-1){finish();return;}
  const rest=restAfter(index);
  if(rest>0){phase='rest';remaining=rest;video.pause();announce(`Rest. Up next: ${stepLabel(steps[index+1])}.`);}
  else{index++;remaining=steps[index].work;media();announce(stepLabel(steps[index]));}
 }else{index++;phase='work';remaining=steps[index].work;media();announce(stepLabel(steps[index]));}
 lastSecond=null;draw();
}
function tick(){
 if(!running)return;let now=Date.now(), live=now-deadline<1000; // no sounds when catching up after the tab was hidden
 if(now>=deadline&&live)chime();
 while(running&&now>=deadline){advance();if(running)deadline+=remaining*1000;}
 if(running){
  remaining=Math.max(0,(deadline-now)/1000);
  const s=Math.ceil(remaining);
  if(s!==lastSecond){if(lastSecond!==null&&s>=1&&s<=5)tick5(s);lastSecond=s;}
  updateTime();
 }
}
function start(){ensureAudio();if(running||phase==='done')return;running=true;lastSecond=Math.ceil(remaining);deadline=Date.now()+remaining*1000;if(phase==='work')play();acquireWake();announce(phase==='work'?`${stepLabel(steps[index])}. ${workLabel(steps[index])}`:`Rest. Up next: ${stepLabel(steps[index+1])}.`);draw();}
function pause(){tick();if(!running)return;running=false;video.pause();releaseWake();$('wake').textContent='Screen wake lock off while paused';announce('Paused. Press Start to continue.');draw();}
function navigate(delta){tick();let wasRunning=running;index=Math.max(0,Math.min(steps.length-1,index+delta));phase='work';remaining=steps[index].work;lastSecond=Math.ceil(remaining);running=wasRunning;deadline=Date.now()+remaining*1000;media();draw();announce(`${stepLabel(steps[index])}. ${running?'Running.':'Ready.'}`);}
function restart(message){running=false;index=0;phase='work';remaining=steps[0].work;video.pause();releaseWake();media();draw();announce(message);}
function setMode(m){if(m===mode&&steps.length)return;mode=m;try{localStorage.setItem('woMode',mode);}catch{}history.replaceState(null,'',`#${mode}`);build();restart({lift:'Lifting workout',legs:'Partner legs & vertical workout',upper:'Partner upper-body workout',video:'Video workout'}[mode]+' selected. Press Start to begin.');}
for(const i of [0,1]){const el=$(`name${i}`);el.value=names[i];el.addEventListener('change',()=>{names[i]=el.value.trim().slice(0,20)||data.partner_workouts.partners[i];el.value=names[i];try{localStorage.setItem('woNames',JSON.stringify(names));}catch{}draw();});}

/* ---------- full screen ---------- */
const fsEl=()=>document.fullscreenElement||document.webkitFullscreenElement;
function enterFocus(){
 ensureAudio();focusEl.classList.add('is-focus');document.body.classList.add('focus-open');
 const el=document.documentElement, req=el.requestFullscreen||el.webkitRequestFullscreen;
 if(req&&!fsEl()){try{const p=req.call(el);if(p&&p.catch)p.catch(()=>{});}catch{}}
 $('fullscreen').textContent='✕ Exit full screen';
}
function exitFocus(){
 focusEl.classList.remove('is-focus');document.body.classList.remove('focus-open');
 if(fsEl()){const ex=document.exitFullscreen||document.webkitExitFullscreen;try{const p=ex.call(document);if(p&&p.catch)p.catch(()=>{});}catch{}}
 $('fullscreen').textContent='⛶ Full screen';
}
const inFocus=()=>focusEl.classList.contains('is-focus');
$('fullscreen').addEventListener('click',()=>inFocus()?exitFocus():enterFocus());
$('exitFocus').addEventListener('click',exitFocus);
for(const ev of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(ev,()=>{if(!fsEl()&&inFocus())exitFocus();});
document.addEventListener('keydown',e=>{
 if(e.target.closest('input'))return;
 if(e.key==='Escape'&&inFocus())exitFocus();
 else if(e.key==='f'||e.key==='F'){inFocus()?exitFocus():enterFocus();}
 else if(e.key===' '&&inFocus()){e.preventDefault();running?pause():start();}
});

/* ---------- wiring ---------- */
$('start').addEventListener('click',start);$('pause').addEventListener('click',pause);
$('previous').addEventListener('click',()=>navigate(phase==='done'?0:-1));$('next').addEventListener('click',()=>{if(index===steps.length-1)finish();else navigate(1);});
$('restart').addEventListener('click',()=>restart('Workout restarted. Press Start to begin.'));
$('sound').addEventListener('click',()=>{soundOn=!soundOn;try{localStorage.setItem('woSound',soundOn?'on':'off');}catch{}if(soundOn){ensureAudio();setTimeout(()=>tick5(1),50);}drawSound();});
for(const b of document.querySelectorAll('.mode'))b.addEventListener('click',()=>setMode(b.dataset.mode));
$('rest').addEventListener('change',()=>{let value=Number($('rest').value);restSeconds=Number.isFinite(value)?Math.min(300,Math.max(0,Math.round(value))):10;$('rest').value=restSeconds;try{localStorage.setItem('dailyMovementRest',String(restSeconds));}catch{}draw();announce(`Website transition set to ${restSeconds} seconds. Applies to the next transition.`);});
video.addEventListener('error',()=>{if(video.hidden)return;$('mediaError').hidden=false;if(running)pause();});
document.addEventListener('visibilitychange',()=>{tick();if(document.visibilityState==='visible'&&running){acquireWake();if(phase==='work')play();}});
window.addEventListener('pagehide',releaseWake);
build();remaining=steps[0].work;drawSound();setInterval(tick,100);media();draw();
})();
