// DOM rendering for the lobby, live standings, winner screen and solo results. Pure presentation:
// it renders whatever state the server sent, using textContent for every player string.
import { DIFFICULTIES, getDifficulty } from "../../shared/difficulties.js";
import { MODES } from "../../shared/modes.js";
import { ERRORS, initialsOf, START_LIVES } from "../../shared/protocol.js";

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export function avatar(player, size = "") {
  const a = el("span", `avatar ${size}`, player.initials || initialsOf(player.name));
  a.style.setProperty("--avatar", player.color || "#ff3038");
  a.setAttribute("aria-hidden", "true");
  return a;
}

export function errorText(code) {
  if (code === "OFFLINE" || code === "TIMEOUT") return "CAN'T REACH THE GAME SERVER. CHECK YOUR CONNECTION.";
  return ERRORS[code] || "SOMETHING WENT WRONG. TRY AGAIN.";
}

// ---------- lobby ----------

const BLOCKER_HINTS = {
  NOT_ENOUGH_PLAYERS: "NEED AT LEAST 2 CONNECTED PLAYERS TO START.",
  NOT_READY: "WAITING FOR EVERYONE TO READY UP.",
  BAD_STATE: "MATCH IN PROGRESS…"
};

/**
 * @param {object} room   room:state payload
 * @param {string} meId
 * @param {{onKick:(id:string)=>void, onMode:(id:string)=>void, onDifficulty:(id:string)=>void}} actions
 */
let renderedIds = new Set();

export function renderLobby(room, meId, actions) {
  const me = room.players.find((p) => p.id === meId);
  const isHost = room.hostId === meId;
  $("lobbyCode").textContent = room.code;
  $("playerCount").textContent = `${room.players.length} / ${room.maxPlayers}`;

  const list = $("playerList");
  list.textContent = "";
  for (const p of room.players) {
    const li = el("li", `player-row${p.connected ? "" : " offline"}${p.id === meId ? " me" : ""}${renderedIds.has(p.id) ? "" : " new"}`);
    li.append(avatar(p));
    const info = el("div", "player-info");
    const name = el("b", "player-name", p.name);
    if (p.id === meId) name.append(el("small", "you-tag", " (YOU)"));
    const tags = el("div", "player-tags");
    if (p.isHost) tags.append(el("span", "tag host", "♛ HOST"));
    else tags.append(el("span", `tag ${p.ready ? "ready" : "not-ready"}`, p.ready ? "READY" : "NOT READY"));
    tags.append(el("span", `tag conn ${p.connected ? "on" : "off"}`, p.connected ? "ONLINE" : "RECONNECTING…"));
    info.append(name, tags);
    li.append(info);
    if (isHost && p.id !== meId && room.status === "lobby") {
      const kick = el("button", "kick-button", "REMOVE");
      kick.type = "button";
      kick.setAttribute("aria-label", `Remove ${p.name} from the room`);
      kick.addEventListener("click", () => actions.onKick(p.id, p.name));
      li.append(kick);
    }
    list.append(li);
  }
  renderedIds = new Set(room.players.map((p) => p.id));
  for (let i = room.players.length; i < room.maxPlayers; i += 1) {
    list.append(el("li", "player-row empty", "OPEN SLOT"));
  }

  const diffs = $("lobbyDifficulty");
  diffs.textContent = "";
  for (const d of Object.values(DIFFICULTIES)) {
    const selected = room.difficulty === d.id;
    const pill = el("button", `difficulty-pill diff-${d.id}${selected ? " selected" : ""}`);
    pill.type = "button";
    pill.dataset.difficulty = d.id;
    pill.setAttribute("role", "radio");
    pill.setAttribute("aria-checked", String(selected));
    if (!isHost) pill.setAttribute("aria-disabled", "true");
    pill.append(el("b", "", d.name), el("span", "", `${d.levels} LEVELS · ${d.lives} LIVES · ${d.seconds}S`));
    pill.addEventListener("click", () => actions.onDifficulty(d.id));
    diffs.append(pill);
  }
  $("difficultyOwner").textContent = isHost ? "YOU PICK" : "HOST PICKS";

  const modes = $("modeList");
  modes.textContent = "";
  for (const mode of Object.values(MODES)) {
    const card = el("button", `mode-card${room.mode === mode.id ? " selected" : ""}`);
    card.type = "button";
    card.setAttribute("role", "radio");
    card.setAttribute("aria-checked", String(room.mode === mode.id));
    if (!isHost) card.setAttribute("aria-disabled", "true");
    card.append(el("b", "mode-name", mode.name), el("span", "mode-tagline", mode.tagline));
    const rules = el("ul", "mode-rules");
    for (const r of mode.rules) rules.append(el("li", "", r));
    card.append(rules);
    card.addEventListener("click", () => actions.onMode(mode.id));
    modes.append(card);
  }
  $("modeOwner").textContent = isHost ? "YOU PICK" : "HOST PICKS";

  const ready = $("readyToggle");
  const start = $("startMatch");
  ready.hidden = isHost;
  start.hidden = !isHost;
  if (me && !isHost) {
    ready.textContent = "";
    ready.append(me.ready ? "READY — TAP TO UNREADY " : "READY UP ", el("b", "", me.ready ? "✓" : "○"));
    ready.classList.toggle("is-ready", me.ready);
  }
  start.disabled = !room.canStart;
  const hint = $("lobbyHint");
  hint.textContent = "";
  hint.append(el("span", "pulse-dot"));
  if (isHost) hint.append(room.canStart ? " EVERYONE'S IN. HIT START WHEN READY." : ` ${BLOCKER_HINTS[room.startBlocker] || "WAITING…"}`);
  else hint.append(me?.ready ? " WAITING FOR THE HOST TO START…" : " READY UP SO THE HOST CAN START.");
}

// ---------- in-game standings ----------

/**
 * @param {object[]} players  scoreboard rows from the server
 * @param {Map<string,object>} roster  id -> room player (for colours/initials)
 * @param {string} meId
 */
export function renderStandings(players, roster, meId) {
  const list = $("opponents");
  list.textContent = "";
  const sorted = [...players].sort((a, b) => (b.alive - a.alive) || (b.score - a.score));
  let answered = 0;
  let active = 0;
  for (const p of sorted) {
    const info = roster.get(p.id) || { name: p.name };
    const connected = info.connected !== false;
    const li = el("li", `opp${p.id === meId ? " me" : ""}${p.alive ? "" : " out"}${connected ? "" : " offline"}`);
    li.append(avatar({ ...info, name: p.name }, "small"));
    const mid = el("div", "opp-mid");
    const name = el("b", "opp-name", p.id === meId ? `${p.name} (YOU)` : p.name);
    const lives = el("span", "opp-lives");
    for (let i = 0; i < (p.maxLives ?? START_LIVES); i += 1) lives.append(el("i", i < p.lives ? "" : "lost"));
    mid.append(name, lives);
    if (p.modifier) mid.append(el("span", "opp-mod", MODIFIER_SHORT[p.modifier] || p.modifier));
    li.append(mid);
    let statusText = p.answered ? "LOCKED" : "…";
    let statusClass = p.answered ? "locked" : "thinking";
    if (!p.alive) { statusText = p.left ? "LEFT" : "OUT"; statusClass = "out"; }
    else if (!connected) { statusText = "OFFLINE"; statusClass = "offline"; }
    if (p.alive && !p.left) {
      active += 1;
      if (p.answered) answered += 1;
    }
    const right = el("div", "opp-right");
    right.append(el("strong", "opp-score", String(p.score)), el("span", `opp-status ${statusClass}`, statusText));
    li.append(right);
    list.append(li);
  }
  $("answeredCount").textContent = active ? `${answered}/${active} LOCKED` : "";
}

const MODIFIER_SHORT = { mirror: "⚡ MIRROR", fake: "⚡ FAKE ORDERS", shortfuse: "⚡ SHORT FUSE", static: "⚡ STATIC" };

// ---------- winner screen ----------

export function renderWinner(summary, roster, meId, { isHost }) {
  const mode = MODES[summary.mode];
  const winners = summary.rankings.filter((r) => summary.winnerIds.includes(r.id));
  const iWon = summary.winnerIds.includes(meId);
  const diff = summary.difficulty?.name || "";
  $("winnerMode").textContent = `MATCH COMPLETE · ${mode.name}${diff ? ` · ${diff}` : ""} · ${summary.rounds} ROUNDS`;
  const title = $("winnerTitle");
  title.textContent = "";
  if (!winners.length) title.append("NOBODY ", el("span", "", "SURVIVED."));
  else if (winners.length > 1) title.append(el("span", "", "IT'S A TIE."));
  else title.append(`${winners[0].name.toUpperCase()} `, el("span", "", "WINS."));
  $("winnerSub").textContent = iWon
    ? (winners.length > 1 ? "You share the crown. Settle it with a rematch." : "Flawless instincts. Everyone else: run it back.")
    : mode.elimination ? "Last one standing takes it all." : "Highest score takes it all.";
  $("winnerBadge").textContent = iWon ? "★" : "!";
  $("winnerBadge").classList.toggle("won", iWon);

  const body = $("rankBody");
  body.textContent = "";
  summary.rankings.forEach((r, i) => {
    const tr = el("tr", `${r.id === meId ? "me " : ""}${r.rank === 1 && !r.left ? "first" : ""}`);
    tr.append(el("td", "rank", `#${r.rank}`));
    tr.style.setProperty("--row", String(i));
    const who = el("td", "who");
    who.append(avatar({ ...(roster.get(r.id) || {}), name: r.name }, "small"), el("span", "", r.id === meId ? `${r.name} (YOU)` : r.name));
    tr.append(who);
    tr.append(el("td", "num score", String(r.score)), el("td", "num good", String(r.correct)), el("td", "num bad", String(r.mistakes)));
    let status = `${r.lives} ${r.lives === 1 ? "LIFE" : "LIVES"} LEFT`;
    if (r.left) status = "LEFT MATCH";
    else if (!r.alive) status = mode.elimination ? `OUT IN ROUND ${r.eliminatedRound + 1}` : "KNOCKED OUT";
    if (r.bestReactionMs != null) status += ` · BEST ${r.bestReactionMs}MS`;
    tr.append(el("td", "status", status));
    body.append(tr);
  });
  // Restart the winner reveal animation.
  const wrap = document.querySelector(".winner-wrap");
  wrap?.classList.remove("reveal");
  void wrap?.offsetWidth;
  wrap?.classList.add("reveal");
  $("mpPlayAgain").textContent = "";
  $("mpPlayAgain").append(isHost ? "PLAY AGAIN " : "READY FOR ANOTHER ", el("b", "", "↻"));
  $("winnerHint").textContent = isHost ? "PLAY AGAIN restarts with the same mode and difficulty as soon as everyone's ready." : "The host decides when the next match starts.";
}

// ---------- solo results ----------

/**
 * @param {object} summary  game:over payload of a solo run
 * @param {string} meId
 * @param {{practice:boolean, progress:Record<string,number>}} o
 */
export function renderSoloResult(summary, meId, { practice, progress }) {
  const me = summary.rankings.find((r) => r.id === meId) || summary.rankings[0] || { score: 0, correct: 0, mistakes: 0, lives: 0 };
  const d = getDifficulty(summary.difficulty?.id || "easy");
  const reached = summary.completed ? summary.totalLevels : Math.max(0, summary.rounds);
  $("resultEyebrow").textContent = practice ? `PRACTICE COMPLETE · ${d.name}` : `RUN COMPLETE · ${d.name}`;
  $("finalScore").textContent = String(me.score).padStart(4, "0");
  $("statCleared").textContent = practice ? (me.correct ? "✓" : "✗") : `${reached}/${summary.totalLevels}`;
  $("statClearedLabel").textContent = practice ? "PRACTICE LEVEL" : "LEVELS REACHED";
  $("statCorrect").textContent = String(me.correct);
  $("statMistakes").textContent = String(me.mistakes);
  const out = me.lives <= 0;
  const perfect = !out && me.mistakes === 0;
  $("resultTitle").textContent = practice
    ? (me.correct ? "NAILED IT." : "NOT QUITE.")
    : out ? "GAME OVER." : perfect ? "FLAWLESS." : "YOU SURVIVED.";
  const unlocked = progress?.[d.id] || 1;
  $("resultMessage").textContent = practice
    ? "Practice runs don't unlock anything. Play the full set to reach more levels."
    : out
      ? `The buttons won this time. You've unlocked ${unlocked} of ${d.levels} ${d.short} levels for practice.`
      : `All ${d.levels} ${d.short} levels survived${perfect ? " without a single mistake" : ""}. Think you can do better?`;
  const stamp = $("resultStamp");
  stamp.textContent = out ? "✗" : perfect ? "★" : "!";
  stamp.classList.toggle("won", !out);
  const content = document.querySelector(".result-content");
  content?.classList.remove("reveal");
  void content?.offsetWidth;
  content?.classList.add("reveal");
}
