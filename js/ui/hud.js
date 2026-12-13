// Game-screen presentation for solo and multiplayer runs (both server-driven): level strip, progress bar,
// instruction text, score/lives, feedback, transition overlay, stamps and the event feed.
// No game rules live here.
import { START_LIVES } from "../../shared/protocol.js";

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");

export function setHeader({ label, back = "← MAIN MENU" }) {
  const el = $("roundLabel");
  el.textContent = "";
  const [first, second] = label;
  el.append(first);
  if (second) {
    const dot = document.createElement("span");
    dot.textContent = "•";
    el.append(" ", dot, " ", second);
  }
  $("backHome").textContent = back;
}

export function setSidebarMode(multi) {
  $("miniRule").hidden = multi;
  $("opponentsCard").hidden = !multi;
}

/**
 * @param {{number:number,name:string,tier:string,tierLabel:string,overtime?:boolean}} level
 * @param {number} index      0-based round index
 * @param {number|null} total total rounds (null = open-ended)
 */
export function setLevel(level, index, total) {
  $("roundNumber").textContent = pad(level.number);
  $("roundTotal").textContent = level.overtime ? " OT" : level.count ? `/ ${pad(level.count)}` : "";
  $("roundCountLabel").textContent = "LEVEL";
  const badge = $("tierBadge");
  badge.dataset.tier = level.tier;
  badge.textContent = level.tierLabel;
  $("levelName").textContent = level.overtime ? `${level.name} · OVERTIME` : level.name;
  const shown = total ?? index + 1;
  $("levelProgressText").textContent = total ? `${pad(index + 1)} / ${pad(total)}` : `ROUND ${pad(index + 1)}`;
  const bar = $("levelProgress");
  bar.setAttribute("aria-valuenow", String(index + 1));
  bar.setAttribute("aria-valuemax", String(shown));
}

/**
 * Draws the segmented progress bar.
 * @param {{tier:string}[]} plan   one entry per planned round
 * @param {number} current         0-based index of the current round
 * @param {Map<number,boolean>} outcomes  round index -> passed?
 */
export function setProgress(plan, current, outcomes) {
  const bar = $("levelProgress");
  bar.textContent = "";
  plan.forEach((step, i) => {
    const seg = document.createElement("i");
    seg.dataset.tier = step.tier;
    if (outcomes.has(i)) seg.className = outcomes.get(i) ? "done good" : "done bad";
    else if (i === current) seg.className = "current";
    bar.append(seg);
  });
}

export function setText(text) {
  $("roundType").textContent = `ROUND TYPE / ${text.type}`;
  $("roundKicker").textContent = text.kicker;
  setInstruction(text.title, text.highlight);
  $("subInstruction").textContent = text.sub;
}

export function setInstruction(title, highlight) {
  const h = $("instruction");
  h.textContent = "";
  if (title) h.append(title);
  if (title && highlight) h.append(document.createElement("br"));
  if (highlight) {
    const span = document.createElement("span");
    span.textContent = highlight;
    h.append(span);
  }
}

export function setScore(score) {
  $("scoreValue").textContent = String(score).padStart(4, "0");
}

let shownLives = null;

/** Draws the lives; a life lost since the last call gets a break animation. */
export function setLives(lives, max = START_LIVES, { animate = true } = {}) {
  const el = $("livesDisplay");
  el.textContent = "";
  for (let i = 0; i < max; i += 1) {
    const d = document.createElement("i");
    if (i >= lives) d.className = animate && shownLives !== null && i < shownLives ? "lost just-lost" : "lost";
    el.append(d);
  }
  el.setAttribute("aria-label", `${lives} of ${max} lives left`);
  el.dataset.lives = String(lives);
  shownLives = lives;
}

export function resetLives() {
  shownLives = null;
}

/** Brief red pulse over the challenge panel when a life is lost. */
export function loseLifeFlash() {
  const p = panel();
  p.classList.remove("life-lost");
  void p.offsetWidth;
  p.classList.add("life-lost");
}

export function feedback(message, kind = "") {
  const el = $("feedback");
  el.textContent = message;
  el.className = `feedback ${kind}`;
}

export function paintTimer(remainingMs, totalMs) {
  const r = Math.max(0, remainingMs);
  $("timer").textContent = (r / 1000).toFixed(1);
  $("timerBar").style.width = `${totalMs > 0 ? Math.max(0, Math.min(100, (r / totalMs) * 100)) : 0}%`;
  $("timer").classList.toggle("urgent", r > 0 && r <= 3000);
}

export function setModifierTag(modifier) {
  const tag = $("modifierTag");
  tag.hidden = !modifier;
  tag.textContent = modifier ? `⚡ ${modifier.label}` : "";
  $("timer").classList.toggle("fuse", modifier?.id === "shortfuse");
}

export function setFooterNote(text) {
  $("footerNote").textContent = text;
}

// ---------- overlay ----------

/**
 * Level transition card. Resolves nothing; callers hide it with hideOverlay().
 * @param {{level:object, intro?:{title:string,body:string}|null, modifier?:object|null, kicker?:string}} o
 */
export function showOverlay({ level, intro = null, modifier = null, kicker = null }) {
  const overlay = $("levelOverlay");
  $("overlayKicker").textContent = kicker || (level.overtime ? "OVERTIME" : `LEVEL ${pad(level.number)}`);
  const tier = $("overlayTier");
  tier.dataset.tier = level.tier;
  tier.textContent = level.tierLabel;
  $("overlayTitle").textContent = level.name;
  $("overlayIntro").hidden = !intro;
  if (intro) {
    $("overlayIntroTitle").textContent = intro.title;
    $("overlayIntroBody").textContent = intro.body;
  }
  $("overlayModifier").hidden = !modifier;
  if (modifier) {
    $("overlayModifierName").textContent = modifier.label;
    $("overlayModifierDesc").textContent = modifier.desc;
  }
  $("overlayCount").textContent = "";
  overlay.hidden = false;
  overlay.classList.remove("leaving");
  // Restart the entrance animation.
  void overlay.offsetWidth;
  overlay.classList.add("entering");
}

export function setOverlayCount(text) {
  $("overlayCount").textContent = text;
}

export function hideOverlay() {
  const overlay = $("levelOverlay");
  if (overlay.hidden) return;
  overlay.classList.remove("entering");
  overlay.hidden = true;
}

/** Big 3-2-1 style card without level info (match start). */
export function showCountdownCard(title, sub) {
  const overlay = $("levelOverlay");
  $("overlayKicker").textContent = sub;
  $("overlayTier").textContent = "";
  $("overlayTier").dataset.tier = "none";
  $("overlayTitle").textContent = title;
  $("overlayIntro").hidden = true;
  $("overlayModifier").hidden = true;
  overlay.hidden = false;
}

// ---------- stamps, banners, feed ----------

export function stamp(text, kind) {
  const el = $("roundStamp");
  el.textContent = text;
  el.className = `round-stamp ${kind}${text.length > 7 ? " long" : ""}`;
  void el.offsetWidth;
  el.classList.add("show");
}

export function clearStamp() {
  $("roundStamp").className = "round-stamp";
}

export function setSpectating(on, text) {
  const el = $("spectatorBanner");
  el.hidden = !on;
  if (text) el.textContent = text;
}

export function feed(message, kind = "") {
  const host = $("eventFeed");
  const item = document.createElement("div");
  item.className = `feed-item ${kind}`;
  item.textContent = message;
  host.prepend(item);
  while (host.children.length > 4) host.lastElementChild.remove();
  setTimeout(() => item.classList.add("fade"), 3600);
  setTimeout(() => item.remove(), 4200);
}

export function clearFeed() {
  $("eventFeed").textContent = "";
}

export function chaosLayer() {
  return $("chaosLayer");
}

export function panel() {
  return $("challengePanel");
}

export function resetBoard() {
  hideOverlay();
  clearStamp();
  setModifierTag(null);
  setSpectating(false);
  clearFeed();
  feedback("WAITING FOR YOUR MOVE…");
  $("actionArea").textContent = "";
  chaosLayer().textContent = "";
  chaosLayer().className = "chaos-layer";
  panel().classList.remove("mod-static", "shake", "life-lost");
  resetLives();
}
