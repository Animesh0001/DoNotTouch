// Page router: screens, the difficulty-select screen, and which music context each screen
// uses. All game logic runs on the server; js/multiplayer/index.js drives solo runs and
// multiplayer rooms alike.
import { DIFFICULTIES, isDifficulty } from "../shared/difficulties.js";
import { getLevels } from "../shared/levels.js";
import { initMultiplayer, loadUnlocks } from "./multiplayer/index.js";
import { initMusicControl, setMusicContext, startBackgroundMusic } from "./music.js";
import { initSfxControl, sfx } from "./sfx.js";

const SCREENS = ["homeScreen", "difficultyScreen", "gameScreen", "multiScreen", "lobbyScreen", "winnerScreen", "resultScreen"];
// Screens that play the menu playlist. The game screen switches to the difficulty track on
// game:start; results/winner keep the gameplay track until the player leaves them.
const MENU_SCREENS = new Set(["homeScreen", "difficultyScreen", "multiScreen", "lobbyScreen"]);
const DIFFICULTY_KEY = "dpt-difficulty";
const $ = (id) => document.getElementById(id);

let current = "homeScreen";
const show = (id) => {
  if (!SCREENS.includes(id)) return;
  const changed = id !== current;
  current = id;
  SCREENS.forEach((s) => $(s).classList.toggle("active", s === id));
  if (changed) {
    const el = $(id);
    el.classList.remove("screen-enter");
    void el.offsetWidth;
    el.classList.add("screen-enter");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (MENU_SCREENS.has(id)) {
    setMusicContext("menu");
    delete document.body.dataset.difficulty;
  }
};
let toastTimer = null;
const toast = (message) => {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
};

initMusicControl();
initSfxControl();
const mp = initMultiplayer({ show, toast, onSoloExit: () => openDifficulty() });

// ---------- difficulty select ----------
// Cards only select. A run starts from the Play button (or a practice level chip), and both
// go through startSolo().

// null until the player picks a difficulty; the last pick is remembered between visits.
let selected = readDifficulty();
let starting = false;

function readDifficulty() {
  try {
    const v = localStorage.getItem(DIFFICULTY_KEY);
    return isDifficulty(v) ? v : null;
  } catch {
    return null;
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderDifficultyCards() {
  const grid = $("difficultyGrid");
  grid.textContent = "";
  for (const d of Object.values(DIFFICULTIES)) {
    const card = el("button", `difficulty-card diff-${d.id}`);
    card.type = "button";
    card.dataset.difficulty = d.id;
    card.setAttribute("role", "radio");
    const head = el("div", "difficulty-card-head");
    head.append(el("span", "difficulty-rank", d.id === "easy" ? "LEVEL I" : d.id === "avg" ? "LEVEL II" : "LEVEL III"), el("b", "difficulty-name", d.name));
    const stats = el("dl", "difficulty-stats");
    for (const [label, value] of [["LEVELS", d.levels], ["LIVES", d.lives], ["TIME", `${d.seconds}S`]]) {
      const box = el("div");
      box.append(el("dt", "", label), el("dd", "", String(value)));
      stats.append(box);
    }
    const focus = el("ul", "difficulty-focus");
    for (const f of d.focus) focus.append(el("li", "", f));
    card.append(head, el("p", "difficulty-tagline", d.tagline), stats, focus);
    if (d.id === "mentalist") card.append(el("span", "difficulty-warning", "⚠ HARDEST · 2 LIVES"));
    const badge = el("span", "difficulty-selected", "✓ SELECTED");
    badge.setAttribute("aria-hidden", "true"); // aria-checked already says it
    card.append(badge);
    card.addEventListener("click", () => selectDifficulty(d.id));
    grid.append(card);
  }
}

/** Reflects `selected` on the existing cards (so keyboard focus survives), Play and practice. */
function renderSelection() {
  const cards = [...$("difficultyGrid").children];
  cards.forEach((card, i) => {
    const on = card.dataset.difficulty === selected;
    card.classList.toggle("selected", on);
    card.setAttribute("aria-checked", String(on));
    // Radio group: one tab stop, arrow keys move between cards.
    card.tabIndex = on || (!selected && i === 0) ? 0 : -1;
  });
  $("difficultyActions").hidden = !selected;
  $("levelSelect").hidden = !selected;
  if (!selected) return;
  const label = $("difficultyStart").querySelector("span"); // absent while it reads CONNECTING…
  if (label) label.textContent = `PLAY ${DIFFICULTIES[selected].name}`;
  renderLevelGrid();
}

function onDifficultyKey(e) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
  const cards = [...$("difficultyGrid").children];
  const from = cards.indexOf(e.target.closest(".difficulty-card"));
  if (from < 0) return;
  e.preventDefault();
  const next = cards[(from + step + cards.length) % cards.length];
  selectDifficulty(next.dataset.difficulty);
  if (next.tabIndex === 0) next.focus();
}

function renderLevelGrid() {
  const d = DIFFICULTIES[selected];
  const unlocked = Math.max(1, Math.min(d.levels, loadUnlocks().progress?.[selected] || 1));
  $("levelSelectInfo").textContent = `${unlocked} / ${d.levels} UNLOCKED`;
  const grid = $("levelGrid");
  grid.textContent = "";
  for (const level of getLevels(selected)) {
    const open = level.number <= unlocked;
    const b = el("button", `level-chip${open ? "" : " locked"}`);
    b.type = "button";
    b.disabled = !open;
    b.dataset.level = String(level.number);
    b.append(el("b", "", String(level.number).padStart(2, "0")), el("span", "", open ? level.text.type : "LOCKED"));
    b.setAttribute("aria-label", open ? `Practise level ${level.number}: ${level.text.type}` : `Level ${level.number} is locked`);
    if (open) b.addEventListener("click", () => startSolo({ level: level.number, button: b }));
    grid.append(b);
  }
}

function selectDifficulty(id) {
  // The server already has the chosen difficulty once a start is in flight.
  if (starting || !isDifficulty(id)) return;
  if (id !== selected) sfx.click();
  selected = id;
  try { localStorage.setItem(DIFFICULTY_KEY, id); } catch { /* storage disabled */ }
  renderSelection();
}

function openDifficulty() {
  renderSelection();
  show("difficultyScreen");
}

async function startSolo({ level = null, button = $("difficultyStart") } = {}) {
  if (starting || !selected) return;
  starting = true;
  startBackgroundMusic();
  try {
    await mp.startSolo({ difficulty: selected, level, button });
  } finally {
    starting = false;
  }
}

// ---------- wiring ----------

$("soloStart").addEventListener("click", () => {
  startBackgroundMusic();
  openDifficulty();
});
$("difficultyBack").addEventListener("click", () => show("homeScreen"));
$("difficultyGrid").addEventListener("keydown", onDifficultyKey);
$("difficultyStart").addEventListener("click", () => startSolo());
$("multiStart").addEventListener("click", () => {
  startBackgroundMusic();
  mp.open();
});
$("backHome").addEventListener("click", () => {
  if (mp.isInMatch()) mp.leaveMatch();
  else show("homeScreen");
});
$("multiBack").addEventListener("click", () => show("homeScreen"));
$("playAgain").addEventListener("click", (e) => mp.replaySolo(e.currentTarget));
$("resultDifficulty").addEventListener("click", openDifficulty);
$("resultHome").addEventListener("click", () => show("homeScreen"));
$("roomCode").addEventListener("input", (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
});
document.querySelector(".brand").addEventListener("click", (e) => {
  e.preventDefault();
  if (mp.isInMatch()) return mp.leaveMatch();
  if (mp.isInRoom()) return mp.open();
  show("homeScreen");
});
// Escape quits a solo run (with confirmation); in multiplayer it would forfeit a live match.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && mp.isInMatch() && mp.lastSolo()) mp.leaveMatch();
});

renderDifficultyCards();
renderSelection();

// Invite links (?join=CODE) open the join form with the code filled in; otherwise a seat
// saved in this tab (page reload mid-match) is reclaimed automatically.
const params = new URLSearchParams(window.location.search);
const invite = params.get("join");
if (invite) {
  history.replaceState(null, "", window.location.pathname);
  mp.open(invite);
  $("joinName").focus();
} else {
  mp.resume();
}
