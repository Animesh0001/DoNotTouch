import {rounds, ROUND_COUNT} from "./questions.js";

const $ = (id) => document.getElementById(id);
const colors = ["red","blue","green","yellow"];
const state = {round:0, score:0, lives:3, timer:null, interval:null, remaining:0, locked:false, sound:false, onFinish:null};

function playTone(freq=440,duration=.08){
  if(!state.sound) return;
  try { const ctx=new (window.AudioContext||window.webkitAudioContext)(); const osc=ctx.createOscillator(); const gain=ctx.createGain(); osc.frequency.value=freq; osc.connect(gain); gain.connect(ctx.destination); gain.gain.value=.035; osc.start(); gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+duration); osc.stop(ctx.currentTime+duration); } catch {}
}
function shuffle(items){return [...items].sort(()=>Math.random()-.5)}
function button(color,label=color.toUpperCase(),handler){
  const el=document.createElement("button"); el.className=`game-action ${color}`; el.textContent=label; el.addEventListener("click",handler); return el;
}
function updateHud(){
  $("scoreValue").textContent=String(state.score).padStart(4,"0");
  $("roundNumber").textContent=String(state.round+1).padStart(2,"0");
  $("livesDisplay").innerHTML=Array.from({length:3},(_,i)=>`<i class="${i>=state.lives?"lost":""}"></i>`).join("");
}
function feedback(message,kind=""){
  const el=$("feedback"); el.textContent=message; el.className=`feedback ${kind}`;
}
function stopClock(){clearInterval(state.interval);state.interval=null}
function setTimer(seconds){
  stopClock(); state.remaining=seconds; const total=seconds;
  const paint=()=>{$("timer").textContent=state.remaining.toFixed(1);$("timerBar").style.width=`${Math.max(0,state.remaining/total*100)}%`;};
  paint();
  state.interval=setInterval(()=>{state.remaining=Math.max(0,state.remaining-.1);paint();if(state.remaining<=0){stopClock();if(!state.locked) resolve(false,"TIME'S UP. TOO SLOW.");}},100);
}
function finishRound(success,message){
  if(state.locked)return;state.locked=true;stopClock();
  const area=$("actionArea");area.querySelectorAll("button").forEach(b=>b.disabled=true);
  if(success){const bonus=Math.max(0,Math.ceil(state.remaining*10));state.score+=100+bonus;feedback(`${message} +${100+bonus} POINTS`,"good");playTone(660,.12);}
  else{state.lives--;feedback(message,"bad");playTone(150,.2);}
  updateHud();
  setTimeout(()=>{if(state.lives<=0||state.round>=ROUND_COUNT-1)state.onFinish?.();else{state.round++;loadRound();}},1050);
}
function resolve(success,message){finishRound(success,message)}
function renderButtons(mode){
  const area=$("actionArea");area.innerHTML="";
  const add=(c,label,fn)=>area.append(button(c,label,fn));
  switch(mode){
    case "forbidden": shuffle(colors).forEach(c=>add(c,c.toUpperCase(),()=>resolve(c!=="red",c==="red"?"YOU PRESSED RED. ELIMINATED":"GOOD INSTINCT. RED WAS THE TRAP.")));break;
    case "color": colors.forEach(c=>add(c,c.toUpperCase(),()=>resolve(c==="blue",c==="blue"?"CLEAN HIT.":"WRONG COLOR.")));break;
    case "wait":
      add("red","WAIT…",()=>resolve(false,"TOO EARLY. PATIENCE IS A SKILL."));
      setTimeout(()=>{if(!state.locked){const b=area.querySelector(".game-action.red");if(b){b.className="game-action green";b.textContent="GO!";b.onclick=()=>resolve(true,"PERFECT TIMING.");}}},2200);break;
    case "avoid": colors.forEach(c=>add(c,c.toUpperCase(),()=>resolve(c!==rounds[state.round].target,c===rounds[state.round].target?"THAT WAS THE FORBIDDEN COLOR.":"NICE. YOU AVOIDED THE TRAP.")));break;
    case "quick": add("green","PRESS NOW",()=>resolve(true,"FAST AND ACCURATE."));add("red","NOT THIS",()=>resolve(false,"DISTRACTION GOT YOU."));break;
    case "reverse": colors.forEach(c=>add(c,c.toUpperCase(),()=>resolve(c==="green",c==="green"?"YOU SAW THROUGH THE TRICK.":"THE WORDS GOT YOU.")));break;
    case "decoy":
      add("green","GO!",()=>resolve(false,"THAT WAS A DECOY."));
      setTimeout(()=>{if(!state.locked){const b=area.querySelector(".game-action.green");if(b){b.className="game-action blue";b.textContent="NOW!";b.onclick=()=>resolve(true,"YOU WAITED FOR THE REAL SIGNAL.");}}},3000);break;
    case "quickblue": add("blue","PRESS NOW",()=>resolve(true,"BULLSEYE."));add("yellow","DISTRACTION",()=>resolve(false,"DISTRACTION GOT YOU."));break;
    case "still":
      add("red","DON'T",()=>resolve(false,"YOU COULDN'T RESIST."));
      add("green","PRESS",()=>resolve(false,"YOU COULDN'T RESIST."));
      break;
  }
}
function loadRound(){
  state.locked=false;const r=rounds[state.round];updateHud();
  $("roundType").textContent=`ROUND TYPE / ${r.type}`;
  $("roundKicker").textContent=r.kicker;
  $("instruction").innerHTML=`${r.title}<br><span>${r.highlight}</span>`;
  $("subInstruction").textContent=r.sub;
  feedback("WAITING FOR YOUR MOVE…");
  renderButtons(r.mode);
  setTimer(r.seconds);
}
export function startGame(onFinish){
  state.round=0;state.score=0;state.lives=3;state.onFinish=onFinish;loadRound();
}
export function toggleSound(){state.sound=!state.sound;return state.sound}
export function stopGame(){stopClock()}
