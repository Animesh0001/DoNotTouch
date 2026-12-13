import { LEVEL_COUNT } from "../shared/levels.js";
import { isSoloRunning, startGame, stopGame } from "./game.js";
import { initMultiplayer } from "./multiplayer/index.js";
import { initMusicControl, startBackgroundMusic } from "./music.js";
import { initSfxControl } from "./sfx.js";

const screens = ["homeScreen", "gameScreen", "multiScreen", "lobbyScreen", "winnerScreen", "resultScreen"];
const show = (id) => {
  screens.forEach((s) => document.getElementById(s).classList.toggle("active", s === id));
  window.scrollTo({ top: 0, behavior: "smooth" });
};
let toastTimer = null;
const toast = (message) => {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
};

initMusicControl();
initSfxControl();
const mp = initMultiplayer({ show, toast });

function beginSolo() {
  startBackgroundMusic();
  show("gameScreen");
  startGame(showResults);
}

function showResults(result) {
  const { score, lives, correct, mistakes, levelsCleared } = result;
  document.getElementById("finalScore").textContent = String(score).padStart(4, "0");
  document.getElementById("statCleared").textContent = `${levelsCleared}/${LEVEL_COUNT}`;
  document.getElementById("statCorrect").textContent = String(correct);
  document.getElementById("statMistakes").textContent = String(mistakes);
  document.getElementById("resultTitle").textContent = lives <= 0 ? "NICE TRY." : score >= 2900 ? "INSTINCT MASTER." : score >= 2000 ? "NOT BAD." : "YOU SURVIVED.";
  document.getElementById("resultMessage").textContent = lives <= 0
    ? "The buttons got the better of you. Run it back."
    : `You made it through all ${LEVEL_COUNT} levels. Think you can do better?`;
  show("resultScreen");
}

function goHome() {
  stopGame();
  show("homeScreen");
}

document.getElementById("soloStart").addEventListener("click", beginSolo);
document.getElementById("multiStart").addEventListener("click", () => {
  startBackgroundMusic();
  mp.open();
});
document.getElementById("backHome").addEventListener("click", () => {
  if (mp.isInMatch()) mp.leaveMatch();
  else goHome();
});
document.getElementById("multiBack").addEventListener("click", () => show("homeScreen"));
document.getElementById("playAgain").addEventListener("click", beginSolo);
document.getElementById("resultHome").addEventListener("click", () => show("homeScreen"));
document.getElementById("roomCode").addEventListener("input", (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
});
document.querySelector(".brand").addEventListener("click", (e) => {
  e.preventDefault();
  if (mp.isInMatch()) return mp.leaveMatch();
  if (mp.isInRoom()) return mp.open();
  goHome();
});
// Escape quits solo training only; in multiplayer it would forfeit a live match.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isSoloRunning()) goHome();
});

// Invite links (?join=CODE) open the join form with the code filled in; otherwise a seat
// saved in this tab (page reload mid-match) is reclaimed automatically.
const params = new URLSearchParams(window.location.search);
const invite = params.get("join");
if (invite) {
  history.replaceState(null, "", window.location.pathname);
  mp.open(invite);
  document.getElementById("joinName").focus();
} else {
  mp.resume();
}
