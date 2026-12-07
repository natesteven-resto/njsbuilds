'use strict';
(()=>{
const data=window.WORKOUT, all=data.exercises, $=id=>document.getElementById(id), video=$('demo'), diagram=$('diagram');
const isStrength=e=>e.section==='Strength', isDiagram=e=>/\.svg$/i.test(e.clip);
// A step is one timed block of work: a whole movement, or one set of a strength exercise.
let exercises=[], steps=[], index=0, phase='work', remaining=60, running=false, deadline=0, restSeconds=10, includeStrength=true, wakeLock=null, wakePending=false;
try { const saved=localStorage.getItem('dailyMovementRest'); if(saved!==null&&Number.isFinite(+saved))restSeconds=Math.min(300,Math.max(0,Math.round(+saved))); includeStrength=localStorage.getItem('dailyMovementStrength')!=='off'; } catch {}
$('rest').value=restSeconds;$('strength').checked=includeStrength;
const fmt=n=>`${Math.floor(Math.max(0,Math.ceil(n))/60)}:${String(Math.max(0,Math.ceil(n))%60).padStart(2,'0')}`;
const mins=n=>{const m=Math.round(n/60);return `${m} minute${m===1?'':'s'}`;};
function build(){
 exercises=all.filter(e=>includeStrength||!isStrength(e));steps=[];
 exercises.forEach((ex,ei)=>{const sets=isStrength(ex)?ex.sets||1:1;for(let set=1;set<=sets;set++)steps.push({ex,ei,set,sets,work:ex.work_duration_seconds||60});});
}
// Rest after a step: between sets it is the exercise's own set rest; between exercises it is the
// website transition, stretched to the next exercise's setup time when it needs equipment changes.
function restAfter(i){const a=steps[i],b=steps[i+1];if(!b)return 0;if(a.ex===b.ex)return a.ex.set_rest_seconds??restSeconds;return Math.max(restSeconds,b.ex.setup_seconds||0);}
const totalWork=()=>steps.reduce((t,s)=>t+s.work,0);
const totalTime=()=>steps.reduce((t,s,i)=>t+s.work+restAfter(i),0);
const stepLabel=s=>s.sets>1?`${s.ex.name}, set ${s.set} of ${s.sets}`:s.ex.name;
const workLabel=s=>isStrength(s.ex)?`${s.ex.repetitions}, steady pace.`:'One minute of work.';
function announce(s){$('status').textContent=s;}
async function releaseWake(){if(wakeLock){const old=wakeLock;wakeLock=null;try{await old.release();}catch{}}}
async function acquireWake(){
 if(!running||document.visibilityState!=='visible'||wakeLock||wakePending)return;
 if(!('wakeLock' in navigator)){ $('wake').textContent='Screen wake lock not supported here';return; }
 wakePending=true;
 try {const lock=await navigator.wakeLock.request('screen');if(!running||document.visibilityState!=='visible'){await lock.release();return;}wakeLock=lock;$('wake').textContent='Screen kept awake';lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;$('wake').textContent='Screen wake lock released';});}
 catch{$('wake').textContent='Screen wake lock unavailable in this browser';}finally{wakePending=false;}
}
function play(){if(isDiagram(steps[index].ex))return;const promise=video.play();if(promise)promise.catch(error=>{if(error.name==='AbortError')return;if(running){pause();announce('Playback could not start. Press Start to retry.');}});}
function media(){
 const ex=steps[index].ex, svg=isDiagram(ex);$('mediaError').hidden=true;
 video.hidden=svg;diagram.hidden=!svg;
 if(svg){video.pause();if(diagram.getAttribute('src')!==ex.clip)diagram.src=ex.clip;diagram.alt=`Animated diagram: ${ex.name}`;return;}
 if(video.getAttribute('src')!==ex.clip){video.src=ex.clip;video.poster=ex.thumbnail;video.load();}
 if(running)play();
}
function subtitle(e){return isStrength(e)?`${e.sets} × ${e.repetitions}`:'1 min';}
function draw(){
 const step=steps[index], ex=step.ex, strength=isStrength(ex), next=steps[index+1];
 $('name').textContent=phase==='done'?'Workout complete':ex.name;
 $('counter').textContent=`${String(step.ei+1).padStart(2,'0')} / ${exercises.length}`+(step.sets>1?` · SET ${step.set}/${step.sets}`:'');
 $('phase').textContent=phase==='done'?'SESSION FINISHED':phase==='rest'?(next&&next.ex===ex?'REST BETWEEN SETS':'TRANSITION / REST'):strength?`SET ${step.set} OF ${step.sets} · ${String(ex.repetitions).toUpperCase()}`:running?'MOVE AT YOUR PACE':'READY / PAUSED';
 $('form').textContent=ex.form_instructions.join(' ');
 $('formSource').textContent=strength?`Equipment: ${ex.equipment.join(', ')}. General guidance, not medical advice.`:'Observed technique, not spoken coaching.';
 $('notesSummary').textContent=strength?'Knee and back notes':'What the video doesn’t specify';
 $('notes').replaceChildren(...ex.confidence_notes.map(n=>{let li=document.createElement('li');li.textContent=n;return li;}));
 $('restOverlay').hidden=phase!=='rest';
 $('restTitle').textContent=next&&next.ex===ex?'REST BETWEEN SETS':'TRANSITION / REST';
 $('nextName').textContent=next?(next.sets>1?`${next.ex.name} · set ${next.set} of ${next.sets}`:next.ex.name):'';
 $('restNote').textContent=next&&isStrength(next.ex)?(next.ex===ex?`Then ${next.ex.repetitions}`:`Set up: ${next.ex.equipment.join(', ')}`):'Website setting — not a video instruction';
 $('start').disabled=running||phase==='done';$('start').textContent=remaining<step.work&&phase==='work'?'Resume':'Start';$('pause').disabled=!running;
 $('previous').disabled=index===0&&phase!=='done';$('next').disabled=phase==='done';
 $('next').textContent=strength&&phase==='work'?'Set done →':'Next →';
 $('total').textContent=fmt(totalTime());
 const strengthCount=exercises.filter(isStrength).length, moveCount=exercises.length-strengthCount;
 $('summary').textContent=strengthCount?`${moveCount} movements + ${strengthCount} lifts · ${mins(totalWork())} of work · Rack, bench, cable`:`${moveCount} movements · ${mins(totalWork())} of work · No equipment`;
 $('queueCount').textContent=phase==='done'?'Complete':`${exercises.length-1-step.ei} remaining`;
 let section='';
 $('upcoming').replaceChildren(...exercises.flatMap((e,i)=>{
  const out=[], sec=e.section||'Daily movement';
  if(sec!==section&&(section||strengthCount)){const h=document.createElement('li');h.className='section';h.textContent=sec;out.push(h);}
  section=sec;
  const li=document.createElement('li'), passed=i<step.ei||phase==='done';li.className=passed?'done':i===step.ei?'current':'';
  const num=document.createElement('span');num.className='order';num.textContent=String(i+1).padStart(2,'0');
  const img=document.createElement('img');img.src=e.thumbnail;img.alt='';img.loading='lazy';
  const txt=document.createElement('div'), title=document.createElement('strong'), sub=document.createElement('small');
  title.textContent=e.name;sub.textContent=passed?'Passed':i===step.ei?`Current · ${subtitle(e)}`:subtitle(e);
  txt.append(title,sub);li.append(num,img,txt);out.push(li);return out;}));
 updateTime();
}
function updateTime(){
 $('timer').textContent=fmt(remaining);$('timer').setAttribute('aria-label',`${Math.ceil(remaining)} seconds remaining`);
 const total=totalWork(), before=steps.slice(0,index).reduce((t,s)=>t+s.work,0), cur=steps[index].work;
 const workDone=phase==='done'?total:before+(phase==='rest'?cur:cur-remaining);
 $('progress').style.width=`${Math.max(0,Math.min(100,workDone/total*100))}%`;
}
function finish(){running=false;phase='done';remaining=0;video.pause();releaseWake();announce(`Workout complete. ${exercises.length} exercises finished.`);draw();}
function advance(){
 if(phase==='work'){
  if(index===steps.length-1){finish();return;}
  const rest=restAfter(index);
  if(rest>0){phase='rest';remaining=rest;video.pause();announce(`Rest. Up next: ${stepLabel(steps[index+1])}.`);}
  else{index++;remaining=steps[index].work;media();announce(stepLabel(steps[index]));}
 }else{index++;phase='work';remaining=steps[index].work;media();announce(stepLabel(steps[index]));}
 draw();
}
function tick(){if(!running)return;let now=Date.now();while(running&&now>=deadline){advance();if(running)deadline+=remaining*1000;}if(running){remaining=Math.max(0,(deadline-now)/1000);updateTime();}}
function start(){if(running||phase==='done')return;running=true;deadline=Date.now()+remaining*1000;if(phase==='work')play();acquireWake();announce(phase==='work'?`${stepLabel(steps[index])}. ${workLabel(steps[index])}`:`Rest. Up next: ${stepLabel(steps[index+1])}.`);draw();}
function pause(){tick();if(!running)return;running=false;video.pause();releaseWake();$('wake').textContent='Screen wake lock off while paused';announce('Paused. Press Start to continue.');draw();}
function navigate(delta){tick();let wasRunning=running;index=Math.max(0,Math.min(steps.length-1,index+delta));phase='work';remaining=steps[index].work;running=wasRunning;deadline=Date.now()+remaining*1000;media();draw();announce(`${stepLabel(steps[index])}. ${running?'Running.':'Ready.'}`);}
function restart(message){running=false;index=0;phase='work';remaining=steps[0].work;video.pause();releaseWake();media();draw();announce(message);}
$('start').addEventListener('click',start);$('pause').addEventListener('click',pause);
$('previous').addEventListener('click',()=>navigate(phase==='done'?0:-1));$('next').addEventListener('click',()=>{if(index===steps.length-1)finish();else navigate(1);});
$('restart').addEventListener('click',()=>restart('Workout restarted. Press Start to begin.'));
$('rest').addEventListener('change',()=>{let value=Number($('rest').value);restSeconds=Number.isFinite(value)?Math.min(300,Math.max(0,Math.round(value))):10;$('rest').value=restSeconds;try{localStorage.setItem('dailyMovementRest',String(restSeconds));}catch{}draw();announce(`Website transition set to ${restSeconds} seconds. Applies to the next transition.`);});
$('strength').addEventListener('change',()=>{includeStrength=$('strength').checked;try{localStorage.setItem('dailyMovementStrength',includeStrength?'on':'off');}catch{}build();restart(includeStrength?'Strength block added. Workout reset to the start.':'Strength block removed. Workout reset to the start.');});
video.addEventListener('error',()=>{if(video.hidden)return;$('mediaError').hidden=false;if(running)pause();});
document.addEventListener('visibilitychange',()=>{tick();if(document.visibilityState==='visible'&&running){acquireWake();if(phase==='work')play();}});
window.addEventListener('pagehide',releaseWake);build();remaining=steps[0].work;setInterval(tick,100);media();draw();
})();
