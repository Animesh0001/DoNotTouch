// Match controller for solo runs and multiplayer rooms: create/join/rejoin, lobby actions,
// solo starts, and turning server events into screens. Every game state shown here comes
// from the server (lives, score, deadlines, correctness); the client never scores.
import { DIFFICULTIES, getDifficulty, isDifficulty } from "../../shared/difficulties.js";
import { MODES } from "../../shared/modes.js";
import { normalizeRoomCode, sanitizeName } from "../../shared/protocol.js";
import { SERVER_URL, SERVER_URL_MISSING } from "../config.js";
import { setMusicContext } from "../music.js";
import { runRound } from "../round.js";
import { sfx } from "../sfx.js";
import * as hud from "../ui/hud.js";
import * as net from "./net.js";
import { errorText, renderLobby, renderSoloResult, renderStandings, renderWinner } from "./views.js";

const SESSION_KEY = "dpt-session";
const UNLOCK_KEY = "dpt-unlocks";
const $ = (id) => document.getElementById(id);

const s = {
  code: null,
  token: null,
  me: null,
  room: null,
  roster: new Map(),
  game: null,
  summary: null,
  solo: null, // { difficulty, level|null } while in (or just after) a solo run
  view: null, // entry | lobby | game | winner | solo-result
  hadConnection: false,
  rejoining: false
};

let ui = { show: () => {}, toast: () => {}, onSoloExit: () => {} };

// ---------- persistence ----------

function saveSession() {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: s.code, token: s.token, solo: s.solo })); } catch { /* storage disabled */ }
}

function loadSession() {
  try {
    const data = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    return data && normalizeRoomCode(data.code) && typeof data.token === "string" ? data : null;
  } catch {
    return null;
  }
}

function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* storage disabled */ }
  s.code = null;
  s.token = null;
  s.me = null;
  s.room = null;
  s.roster = new Map();
  s.summary = null;
}

/** Signed unlock token issued by the server (the client can't forge or edit it). */
export function loadUnlocks() {
  try {
    const data = JSON.parse(localStorage.getItem(UNLOCK_KEY) || "null");
    if (data && typeof data.token === "string" && data.progress && typeof data.progress === "object") return data;
  } catch { /* ignore */ }
  return { token: null, progress: Object.fromEntries(Object.keys(DIFFICULTIES).map((id) => [id, 1])) };
}

function saveUnlocks(token, progress) {
  if (typeof token !== "string" || !progress) return;
  try { localStorage.setItem(UNLOCK_KEY, JSON.stringify({ token, progress })); } catch { /* storage disabled */ }
}

// ---------- screens ----------

function go(view) {
  s.view = view;
  const screen = { entry: "multiScreen", lobby: "lobbyScreen", game: "gameScreen", winner: "winnerScreen", "solo-result": "resultScreen" }[view];
  ui.show(screen);
  paintSystemStatus();
}

function showLobby() {
  if (!s.room) return;
  go("lobby");
  paintLobby();
}

function paintLobby() {
  if (!s.room) return;
  renderLobby(s.room, s.me, { onKick: kick, onMode: setMode, onDifficulty: setDifficulty });
}

const isHost = () => s.room?.hostId === s.me;
const myRow = () => s.room?.players.find((p) => p.id === s.me);

function updateRoster(room) {
  s.roster = new Map(room.players.map((p) => [p.id, p]));
}

// ---------- connection status ----------

function paintSystemStatus() {
  const status = net.getStatus();
  const inMp = Boolean(s.code) || s.view === "entry";
  const pill = $("systemStatus");
  const text = $("systemStatusText");
  if (!inMp || status === "idle") {
    pill.dataset.state = "idle";
    text.textContent = "SYSTEM ONLINE";
  } else {
    pill.dataset.state = status;
    text.textContent = { online: "SERVER ONLINE", connecting: "CONNECTING…", reconnecting: "RECONNECTING…", offline: "SERVER OFFLINE" }[status] || "SYSTEM ONLINE";
  }
  const lobbyPill = $("lobbyNet");
  lobbyPill.dataset.state = status === "online" ? "online" : status === "offline" ? "offline" : "reconnecting";
  lobbyPill.lastElementChild.textContent = status === "online" ? "CONNECTED" : status === "offline" ? "OFFLINE" : "RECONNECTING…";
  const banner = $("netBanner");
  const showBanner = Boolean(s.code) && (status === "reconnecting" || status === "offline");
  banner.hidden = !showBanner;
  $("netBannerText").textContent = status === "offline"
    ? "LOST CONNECTION TO THE GAME SERVER. RETRYING…"
    : "CONNECTION LOST — RECONNECTING. YOUR SEAT AND SCORE ARE SAFE.";
}

let wakeTimer = null;
async function ensureConnected(noteId = "serverNoteText") {
  const note = $(noteId);
  const idle = note?.dataset.idle || note?.textContent || "";
  if (note && !note.dataset.idle) note.dataset.idle = idle;
  if (SERVER_URL_MISSING) {
    // Deployed without DPT_SERVER_URL: the page's own host has no game server, so don't
    // pretend it's a temporary outage.
    console.error("[dpt] No game server configured: set DPT_SERVER_URL to the Render URL in the frontend host's environment variables and redeploy.");
    if (note) note.textContent = "GAME SERVER NOT CONFIGURED FOR THIS SITE.";
    ui.toast(errorText("SERVER_NOT_CONFIGURED"));
    return false;
  }
  clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => { if (note) note.textContent = "WAKING UP THE GAME SERVER… THIS CAN TAKE UP TO A MINUTE."; }, 3500);
  try {
    await net.connect();
    if (note) note.textContent = idle;
    return true;
  } catch {
    if (note) note.textContent = "GAME SERVER UNREACHABLE. TRY AGAIN IN A MOMENT.";
    ui.toast(errorText("NO_SERVER"));
    return false;
  } finally {
    clearTimeout(wakeTimer);
  }
}

async function busy(button, label, fn) {
  if (!button) return fn();
  if (button.disabled) return;
  const original = [...button.childNodes].map((n) => n.cloneNode(true));
  button.disabled = true;
  button.textContent = label;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.textContent = "";
    button.append(...original);
  }
}

// ---------- entry actions ----------

function enterRoom(res, { quiet = false } = {}) {
  s.code = res.code;
  s.token = res.token;
  s.me = res.playerId;
  s.room = res.room;
  updateRoster(res.room);
  saveSession();
  if (!quiet) sfx.join();
}

async function createRoom() {
  const name = sanitizeName($("hostName").value);
  if (!name) return ui.toast(errorText("INVALID_NAME"));
  await busy($("createRoom"), "CONNECTING…", async () => {
    if (!(await ensureConnected())) return;
    const res = await net.request("room:create", { name });
    if (!res.ok) return ui.toast(errorText(res.error));
    rememberName(name);
    s.solo = null;
    enterRoom(res);
    showLobby();
  });
}

async function joinRoom() {
  const name = sanitizeName($("joinName").value);
  const code = normalizeRoomCode($("roomCode").value);
  if (!name) return ui.toast(errorText("INVALID_NAME"));
  if (!code) return ui.toast(errorText("INVALID_CODE"));
  await busy($("joinRoom"), "CONNECTING…", async () => {
    if (!(await ensureConnected())) return;
    const res = await net.request("room:join", { code, name });
    if (!res.ok) return ui.toast(errorText(res.error));
    rememberName(name);
    s.solo = null;
    enterRoom(res);
    showLobby();
  });
}

function rememberName(name) {
  try { localStorage.setItem("dpt-name", name); } catch { /* storage disabled */ }
}

function savedName() {
  try { return sanitizeName(localStorage.getItem("dpt-name") || ""); } catch { return ""; }
}

/**
 * Starts a solo run on the server. `level` (optional) replays one unlocked level as
 * practice; the server checks the signed unlock token and refuses locked levels.
 */
async function startSolo({ difficulty, level = null, button = null }) {
  if (!isDifficulty(difficulty)) return false;
  return busy(button, "CONNECTING…", async () => {
    if (!(await ensureConnected("soloServerNote"))) return false;
    if (s.code) await leaveRoom({ silent: true });
    const unlocks = loadUnlocks();
    const res = await net.request("solo:start", { difficulty, level, unlockToken: unlocks.token, name: savedName() || "YOU" });
    if (!res.ok) {
      ui.toast(errorText(res.error));
      return false;
    }
    saveUnlocks(res.unlockToken, res.progress);
    s.solo = { difficulty, level };
    enterRoom(res, { quiet: true });
    return true;
  });
}

/** Reclaims this tab's seat after a reload or a dropped connection. */
async function rejoin({ quiet = false } = {}) {
  const saved = s.code ? { code: s.code, token: s.token, solo: s.solo } : loadSession();
  if (!saved || s.rejoining) return false;
  s.rejoining = true;
  try {
    if (!(await ensureConnected())) return false;
    const res = await net.request("room:rejoin", { code: saved.code, token: saved.token });
    if (!res.ok) {
      const wasInRoom = Boolean(s.code);
      const wasSolo = Boolean(saved.solo);
      teardownGame();
      clearSession();
      if (wasSolo) {
        // A finished or abandoned solo run is simply gone; return to difficulty select.
        if (s.view === "game") { ui.toast("YOUR SOLO RUN ENDED WHILE YOU WERE AWAY."); ui.onSoloExit(); }
        return false;
      }
      if (!quiet || wasInRoom) ui.toast(errorText(res.error));
      if (s.view && s.view !== "entry") go("entry");
      return false;
    }
    s.solo = res.room.solo ? (saved.solo || { difficulty: res.room.difficulty, level: null }) : null;
    enterRoom(res, { quiet: true });
    if (res.game && res.game.status !== "finished") restoreGame(res.game);
    else if (s.view === "game") {
      teardownGame();
      if (res.room.lastResults) showWinner(res.room.lastResults);
      else showLobby();
    } else if (s.view !== "winner" && !s.solo) showLobby();
    return true;
  } finally {
    s.rejoining = false;
  }
}

// ---------- lobby actions ----------

async function leaveRoom({ toHome = false, silent = false } = {}) {
  await net.request("room:leave");
  const wasSolo = Boolean(s.solo);
  teardownGame();
  clearSession();
  if (silent) return;
  if (wasSolo) {
    s.view = null;
    ui.onSoloExit();
  } else if (toHome) {
    ui.show("homeScreen");
    s.view = null;
  } else go("entry");
  paintSystemStatus();
}

async function toggleReady() {
  const me = myRow();
  if (!me) return;
  const res = await net.request("room:ready", { ready: !me.ready });
  if (!res.ok) ui.toast(errorText(res.error));
}

async function setMode(mode) {
  if (!isHost()) return ui.toast("ONLY THE HOST CAN CHANGE THE MODE.");
  if (s.room.mode === mode) return;
  const res = await net.request("room:mode", { mode });
  if (!res.ok) ui.toast(errorText(res.error));
}

async function setDifficulty(difficulty) {
  if (!isHost()) return ui.toast("ONLY THE HOST CAN CHANGE THE DIFFICULTY.");
  if (s.room.difficulty === difficulty) return;
  const res = await net.request("room:difficulty", { difficulty });
  if (!res.ok) ui.toast(errorText(res.error));
}

async function kick(playerId, name) {
  if (!window.confirm(`Remove ${name} from the room?`)) return;
  const res = await net.request("room:kick", { playerId });
  if (!res.ok) ui.toast(errorText(res.error));
}

async function startMatch() {
  await busy($("startMatch"), "STARTING…", async () => {
    const res = await net.request("room:start");
    if (!res.ok) ui.toast(errorText(res.error));
  });
}

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  ui.toast(done);
}

function inviteLink() {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("join", s.code);
  return url.toString();
}

// ---------- match ----------

function modeInfo(id) {
  if (id === "solo") return { id: "solo", name: s.solo?.level ? "PRACTICE" : "SOLO RUN", elimination: false, modifiers: false };
  return MODES[id];
}

function newGameState({ mode, difficulty, players, totalRounds, plan }) {
  const d = difficulty && isDifficulty(difficulty.id) ? difficulty : getDifficulty("easy");
  return {
    mode: modeInfo(mode),
    difficulty: d,
    players,
    totalRounds,
    plan: (Array.isArray(plan) ? plan : []).map((p) => ({ tier: d.id, number: p.number, name: p.name })),
    outcomes: new Map(),
    round: null,
    ctrl: null,
    startTimer: null,
    countdownTimer: null,
    myResultShown: false,
    pendingResult: null
  };
}

function teardownGame() {
  const g = s.game;
  if (!g) return;
  g.ctrl?.destroy();
  clearTimeout(g.startTimer);
  clearInterval(g.countdownTimer);
  hud.hideOverlay();
  s.game = null;
}

function footerNote(g) {
  if (g.mode.id === "solo") return `${g.difficulty.lives} LIVES · ${g.difficulty.seconds}S PER LEVEL`;
  return g.mode.elimination ? "LAST ONE STANDING WINS." : g.mode.modifiers ? "EXPECT CHAOS." : "HIGHEST SCORE WINS.";
}

function setupGameScreen(data) {
  teardownGame();
  s.game = newGameState(data);
  s.summary = null;
  const g = s.game;
  hud.resetBoard();
  const solo = g.mode.id === "solo";
  hud.setHeader({ label: solo ? [g.mode.name, g.difficulty.name] : [g.mode.name, `${g.difficulty.short} · ROOM ${s.code}`], back: solo ? "← QUIT RUN" : "← LEAVE MATCH" });
  hud.setSidebarMode(!solo);
  hud.setFooterNote(footerNote(g));
  const first = g.plan[0];
  if (first) hud.setLevel({ number: first.number, name: first.name, tier: g.difficulty.id, tierLabel: g.difficulty.short, count: g.difficulty.levels }, 0, data.totalRounds);
  hud.setProgress(g.plan, 0, g.outcomes);
  document.body.dataset.difficulty = g.difficulty.id;
  setMusicContext(g.difficulty.id);
  paintMyStats({ animate: false });
  renderStandings(g.players, s.roster, s.me);
  go("game");
}

function paintMyStats({ animate = true } = {}) {
  const g = s.game;
  const mine = g?.players.find((p) => p.id === s.me);
  hud.setScore(mine?.score ?? 0);
  hud.setLives(mine?.lives ?? 0, mine?.maxLives ?? g?.difficulty.lives, { animate });
  const out = g && mine && !mine.alive;
  const notInGame = g && !mine;
  if (g?.mode.id === "solo") return;
  if (out || notInGame) {
    hud.setSpectating(true, notInGame ? "YOU JOINED MID-MATCH — SPECTATING." : g.mode.elimination ? "YOU'RE ELIMINATED — SPECTATING." : "KNOCKED OUT — SPECTATING.");
  }
}

function runCountdown(startsAt, title, sub) {
  const g = s.game;
  clearInterval(g.countdownTimer);
  hud.showCountdownCard(title, sub);
  let last = null;
  const paint = () => {
    const left = startsAt - net.clock();
    const sec = Math.max(0, Math.ceil(left / 1000));
    if (sec !== last) {
      last = sec;
      hud.setOverlayCount(sec > 0 ? String(sec) : "GO!");
      if (sec > 0) sfx.tick();
      else sfx.go();
    }
    if (left <= -400) clearInterval(g.countdownTimer);
  };
  paint();
  g.countdownTimer = setInterval(paint, 100);
}

function onGameStart(data) {
  if (!s.code) return;
  setupGameScreen(data);
  const g = s.game;
  const who = g.mode.id === "solo" ? `${g.difficulty.lives} LIVES · ${g.difficulty.seconds}S EACH` : `${data.players.length} PLAYERS`;
  runCountdown(data.startsAt, "GET READY", `${g.mode.name} · ${g.difficulty.name} · ${who}`);
}

function onRound(r) {
  const g = s.game;
  if (!g || !r) return;
  clearInterval(g.countdownTimer);
  clearTimeout(g.startTimer);
  g.ctrl?.destroy();
  g.ctrl = null;
  g.round = r;
  g.myResultShown = false;
  g.pendingResult = null;
  while (g.plan.length <= r.index) g.plan.push({ tier: g.difficulty.id });
  for (const p of g.players) p.answered = false;
  hud.setLevel(r.level, r.index, r.totalRounds);
  hud.setProgress(g.plan, r.index, g.outcomes);
  hud.setModifierTag(null);
  hud.clearStamp();
  hud.setFooterNote(footerNote(g));
  hud.feedback(r.spectating ? "SPECTATING…" : "GET READY…");
  hud.paintTimer(r.deadline - r.startsAt, r.deadline - r.startsAt);
  $("actionArea").textContent = "";
  renderStandings(g.players, s.roster, s.me);
  if (!r.spectating) hud.setSpectating(false);

  const wait = r.startsAt - net.clock();
  if (wait > 120) {
    hud.showOverlay({ level: r.level, intro: r.level.intro, modifier: r.modifier, kicker: r.level.intro ? `NEW CHALLENGE · LEVEL ${String(r.level.number).padStart(2, "0")}` : null });
    if (r.level.intro) sfx.levelUp();
    const paintCount = () => {
      const left = r.startsAt - net.clock();
      hud.setOverlayCount(left > 0 ? `STARTS IN ${Math.ceil(left / 1000)}` : "");
    };
    paintCount();
    g.countdownTimer = setInterval(paintCount, 200);
    g.startTimer = setTimeout(() => begin(r), wait);
  } else {
    begin(r);
  }
}

function begin(r) {
  const g = s.game;
  if (!g || g.round !== r) return;
  clearInterval(g.countdownTimer);
  hud.hideOverlay();
  if (!r.spectating) sfx.go();
  g.ctrl = runRound({
    round: r,
    clock: net.clock,
    interactive: !r.spectating && !g.pendingResult,
    onSubmit: async (answer, clientElapsedMs) => {
      const res = await net.request("game:answer", { roundId: r.roundId, answer, clientElapsedMs });
      if (res.ok) {
        g.myResultShown = true;
        return { correct: res.correct, reason: res.reason, points: res.points };
      }
      hud.feedback(errorText(res.error), "bad");
      return null;
    },
    onExpire: () => { if (!r.spectating) hud.feedback("TIME'S UP. WAITING FOR RESULTS…", "bad"); }
  });
  if (g.pendingResult) {
    g.ctrl.showResult(g.pendingResult);
    g.myResultShown = true;
  }
}

function onSubmitted({ roundId, playerId }) {
  const g = s.game;
  if (!g || g.round?.roundId !== roundId) return;
  const p = g.players.find((x) => x.id === playerId);
  if (p) p.answered = true;
  renderStandings(g.players, s.roster, s.me);
}

function onReveal(rev, { replay = false } = {}) {
  const g = s.game;
  if (!g) return;
  clearTimeout(g.startTimer);
  clearInterval(g.countdownTimer);
  hud.hideOverlay();
  g.ctrl?.lock();
  g.players = rev.players;
  const mine = rev.results[s.me];
  if (mine) {
    g.outcomes.set(rev.index, mine.correct);
    if (!g.myResultShown) {
      if (g.ctrl) g.ctrl.showResult(mine);
      else hud.feedback(mine.reason, mine.correct ? "good" : "bad");
      g.myResultShown = true;
    }
  }
  hud.setProgress(g.plan, rev.index, g.outcomes);
  hud.setFooterNote(`ANSWER · ${rev.solution}`);
  paintMyStats({ animate: !replay });
  for (const e of rev.eliminated) {
    if (e.id === s.me) {
      if (!replay) sfx.eliminated();
      hud.stamp(g.mode.id === "solo" ? "GAME OVER" : rev.knockout, "bad");
    } else {
      hud.feed(`✖ ${e.name} ${rev.knockout}`, "bad");
      if (!replay) sfx.eliminated();
    }
  }
  renderStandings(g.players, s.roster, s.me);
}

function showWinner(summary) {
  s.summary = summary;
  renderWinner(summary, s.roster, s.me, { isHost: isHost() });
  go("winner");
}

function onGameOver(summary) {
  const solo = Boolean(s.solo) || summary.mode === "solo";
  teardownGame();
  if (solo) {
    // The server deletes a solo room when the run ends.
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* storage disabled */ }
    const progress = loadUnlocks().progress;
    renderSoloResult(summary, s.me, { practice: Boolean(s.solo?.level), progress });
    s.summary = summary;
    s.code = null;
    s.token = null;
    s.room = null;
    go("solo-result");
    if (summary.completed) sfx.victory();
    else sfx.defeat();
    return;
  }
  showWinner(summary);
  if (summary.winnerIds.includes(s.me)) sfx.victory();
  else sfx.defeat();
}

function restoreGame(snap) {
  setupGameScreen({ mode: snap.mode, difficulty: snap.difficulty, players: snap.players, totalRounds: snap.totalRounds, plan: snap.plan });
  const g = s.game;
  if (snap.status === "countdown") {
    runCountdown(snap.startsAt, "GET READY", "RECONNECTED");
  } else if (snap.round) {
    if (snap.yourResult) g.pendingResult = snap.yourResult;
    onRound(snap.round);
  } else if (snap.reveal) {
    hud.setLevel(snap.reveal.level, snap.reveal.index, snap.totalRounds);
    onReveal(snap.reveal, { replay: true });
    hud.feedback("RECONNECTED. NEXT ROUND INCOMING…");
  }
  hud.feed("RECONNECTED — YOU'RE BACK IN.", "good");
}

// ---------- room events ----------

function onRoomState(room) {
  if (!s.code || room.code !== s.code) return;
  const prev = s.room;
  s.room = room;
  updateRoster(room);
  if (prev && !room.solo) {
    const before = new Map(prev.players.map((p) => [p.id, p]));
    const after = new Map(room.players.map((p) => [p.id, p]));
    for (const p of room.players) {
      const old = before.get(p.id);
      if (!old && p.id !== s.me) {
        if (s.view === "lobby") { ui.toast(`${p.name.toUpperCase()} JOINED.`); sfx.join(); }
      } else if (old && old.connected !== p.connected && p.id !== s.me && s.view === "game") {
        hud.feed(p.connected ? `${p.name} RECONNECTED` : `${p.name} DISCONNECTED`, p.connected ? "good" : "");
      }
    }
    for (const p of prev.players) {
      if (!after.has(p.id) && p.id !== s.me) {
        if (s.view === "game") hud.feed(`${p.name} LEFT THE MATCH`);
        else if (s.view === "lobby") ui.toast(`${p.name.toUpperCase()} LEFT.`);
      }
    }
    if (prev.difficulty !== room.difficulty && s.view === "lobby" && room.hostId !== s.me) {
      ui.toast(`DIFFICULTY SET TO ${getDifficulty(room.difficulty).name}.`);
    }
  }
  if (s.view === "lobby") paintLobby();
  if (s.view === "game" && s.game) renderStandings(s.game.players, s.roster, s.me);
}

function onHost({ hostId, name }) {
  if (!s.code || s.solo) return;
  const msg = hostId === s.me ? "THE HOST LEFT — YOU'RE THE HOST NOW." : `${name.toUpperCase()} IS NOW THE HOST.`;
  if (s.view === "game") hud.feed(msg);
  else ui.toast(msg);
}

function kickedOut(message) {
  teardownGame();
  clearSession();
  go("entry");
  ui.toast(message);
}

// ---------- public API ----------

export function initMultiplayer({ show, toast, onSoloExit }) {
  ui = { show, toast, onSoloExit: onSoloExit || (() => show("homeScreen")) };
  $("createRoom").addEventListener("click", createRoom);
  $("joinRoom").addEventListener("click", joinRoom);
  for (const id of ["hostName", "joinName", "roomCode"]) {
    $(id).addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      if (id === "hostName") createRoom();
      else joinRoom();
    });
  }
  $("lobbyLeave").addEventListener("click", () => leaveRoom());
  $("readyToggle").addEventListener("click", toggleReady);
  $("startMatch").addEventListener("click", startMatch);
  $("copyCode").addEventListener("click", () => copyText(s.code, "ROOM CODE COPIED."));
  $("copyLink").addEventListener("click", () => copyText(inviteLink(), "INVITE LINK COPIED."));
  $("mpToLobby").addEventListener("click", () => (s.room ? showLobby() : go("entry")));
  $("mpPlayAgain").addEventListener("click", async () => {
    if (!s.room) return go("entry");
    if (isHost()) {
      const res = await net.request("room:start");
      if (!res.ok) {
        showLobby();
        ui.toast(errorText(res.error));
      }
    } else {
      const res = await net.request("room:ready", { ready: true });
      showLobby();
      ui.toast(res.ok ? "YOU'RE READY. WAITING FOR THE HOST…" : errorText(res.error));
    }
  });

  const name = savedName();
  if (name) {
    $("hostName").value = name;
    $("joinName").value = name;
  }

  net.on("status", () => paintSystemStatus());
  net.on("connected", () => {
    if (s.hadConnection && s.code) rejoin();
    s.hadConnection = true;
  });
  net.on("room:state", onRoomState);
  net.on("room:host", onHost);
  net.on("room:kicked", () => kickedOut(errorText("KICKED")));
  net.on("room:closed", () => kickedOut("THE ROOM WAS CLOSED."));
  net.on("room:replaced", () => kickedOut("YOU OPENED THIS SEAT IN ANOTHER TAB."));
  net.on("solo:unlock", (d) => saveUnlocks(d?.token, d?.progress));
  net.on("game:start", onGameStart);
  net.on("game:round", onRound);
  net.on("game:submitted", onSubmitted);
  net.on("game:reveal", (rev) => onReveal(rev));
  net.on("game:over", onGameOver);

  return {
    /** Opens the create/join screen (or the lobby if already in a room). */
    open(prefillCode = "") {
      if (prefillCode) $("roomCode").value = normalizeRoomCode(prefillCode) || "";
      if (s.code && s.room && !s.solo) {
        if (s.game) go("game");
        else showLobby();
      } else go("entry");
    },
    /** Called on page load: silently reclaims a seat saved in this tab. */
    resume() {
      const saved = loadSession();
      if (!saved) return false;
      if (saved.solo) {
        s.solo = saved.solo;
      } else {
        go("entry");
        $("serverNoteText").textContent = "REJOINING YOUR ROOM…";
      }
      rejoin({ quiet: true });
      return true;
    },
    startSolo,
    replaySolo: (button) => (s.solo ? startSolo({ ...s.solo, button }) : false),
    lastSolo: () => s.solo,
    isInMatch: () => Boolean(s.game),
    isInRoom: () => Boolean(s.code) && !s.solo,
    leaveMatch() {
      const solo = Boolean(s.solo);
      if (!window.confirm(solo ? "Quit this run? Your progress in this run is lost." : "Leave this match? You'll forfeit your place.")) return false;
      leaveRoom({ toHome: true });
      return true;
    },
    leaveToHome: () => leaveRoom({ toHome: true }),
    serverUrl: SERVER_URL
  };
}
