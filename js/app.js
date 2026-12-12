import {startGame, stopGame} from "./game.js";
import {initMusicControl, startBackgroundMusic} from "./music.js";

const screens=["homeScreen","gameScreen","multiScreen","resultScreen"];
const show=(id)=>{screens.forEach(s=>document.getElementById(s).classList.toggle("active",s===id));window.scrollTo({top:0,behavior:"smooth"});};
const toast=(message)=>{const el=document.getElementById("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2800);};
let lastScore=0;
function beginSolo(){startBackgroundMusic();show("gameScreen");startGame(showResults);}
function showResults(){
  stopGame();
  lastScore=Number(document.getElementById("scoreValue").textContent)||0;
  const lives=document.querySelectorAll("#livesDisplay i:not(.lost)").length;
  document.getElementById("finalScore").textContent=String(lastScore).padStart(4,"0");
  document.getElementById("resultTitle").textContent=lives===0?"NICE TRY.":lastScore>=1200?"INSTINCT MASTER.":lastScore>=700?"NOT BAD.":"YOU SURVIVED.";
  document.getElementById("resultMessage").textContent=lives===0?"The buttons got the better of you. Run it back.":"You made it through all ten rounds. Think you can do better?";
  show("resultScreen");
}
document.getElementById("soloStart").addEventListener("click",beginSolo);
document.getElementById("multiStart").addEventListener("click",()=>{startBackgroundMusic();show("multiScreen");});
document.getElementById("backHome").addEventListener("click",()=>{stopGame();show("homeScreen")});
document.getElementById("multiBack").addEventListener("click",()=>show("homeScreen"));
document.getElementById("playAgain").addEventListener("click",beginSolo);
document.getElementById("resultHome").addEventListener("click",()=>show("homeScreen"));
initMusicControl();
document.getElementById("createRoom").addEventListener("click",()=>{
  startBackgroundMusic();
  const name=document.getElementById("hostName").value.trim();
  if(!name){toast("ENTER YOUR PLAYER NAME FIRST.");return;}
  toast("MULTIPLAYER SERVER COMING IN PHASE 2.");
});
document.getElementById("joinRoom").addEventListener("click",()=>{
  startBackgroundMusic();
  const name=document.getElementById("joinName").value.trim();
  const code=document.getElementById("roomCode").value.trim();
  if(!name||!code){toast("ENTER YOUR NAME AND ROOM CODE.");return;}
  if(code.length!==6){toast("ROOM CODES MUST BE 6 CHARACTERS.");return;}
  toast("ROOM CONNECTION WILL BE ENABLED IN PHASE 2.");
});
document.getElementById("roomCode").addEventListener("input",e=>{e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"");});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){stopGame();show("homeScreen");}});
