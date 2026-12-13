// Background music manager.
//
// One HTMLAudioElement for the lifetime of the page; screens never create their own. The
// app tells the manager which *context* it is in (menu or a difficulty) and the manager
// decides what plays:
//   menu       → the menu playlist, alternating randomly with no immediate repeat
//   easy       → the EASY AS FUCK track (loops)
//   avg        → no track supplied yet: TEMPORARY FALLBACK to the menu playlist (see below)
//   mentalist  → the MENTALIST track (loops)
// Switching context fades the current track out before the next one starts, so two tracks
// never play at once. A context that resolves to the playlist already playing continues
// without a restart (e.g. menu → lobby).
//
// Why music used to fail: the old controller pointed at assets/music/track-01..05.mp3, which
// never existed. After five 404s it set a permanent "unavailable" flag and never recovered.
// Now failures are tracked per file and retried after a cool-down, and a missing file only
// silences its own context.
//
// Game sound effects live in sfx.js (Web Audio, separate toggle) and are not touched here.

export const TRACKS = {
  menuSuspense: { title: "Suspense Tension Background", src: "assets/audio/menu/suspense-tension-background.mp3" },
  menuHorror: { title: "Horror Tension", src: "assets/audio/menu/horror-tension.mp3" },
  easy: { title: "Vanity (damhall)", src: "assets/audio/difficulty/damhall-vanity-647858.mp3" },
  mentalist: { title: "Bass Trap (redoctopus)", src: "assets/audio/difficulty/redoctopus-bass-trap-648338.mp3" }
};

export const PLAYLISTS = {
  menu: { tracks: [TRACKS.menuSuspense, TRACKS.menuHorror], shuffle: true },
  easy: { tracks: [TRACKS.easy], loop: true },
  mentalist: { tracks: [TRACKS.mentalist], loop: true }
};

// AVG has no supplied track. TEMPORARY FALLBACK: it uses the menu playlist instead of
// borrowing another difficulty's track. Replace with { avg: "avg" } plus an `avg` playlist
// once a licensed AVG track is added (see AUDIO_LICENSES.md).
const CONTEXT_PLAYLIST = { menu: "menu", easy: "easy", avg: "menu", mentalist: "mentalist" };
export const AVG_USES_FALLBACK = CONTEXT_PLAYLIST.avg !== "avg";

const STORAGE_KEY = "dpt-music-muted";
export const DEFAULT_VOLUME = 0.25;
const FADE_IN_MS = 900;
const FADE_OUT_MS = 600;
const RETRY_FAILED_AFTER_MS = 60_000;
// Events that count as a user gesture for browser autoplay policies.
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "keydown"];

let audio = null;
let button = null;
let initialized = false;
let muted = readMutedPref();
let unlocked = false;
let unlockArmed = false;
let context = "menu";
let playlistId = null;   // playlist currently loaded in the element
let track = null;        // track currently loaded
let lastTrack = null;
let generation = 0;      // bumps on every load; stale callbacks compare against it
let pausedForHidden = false;
let switching = false;
let volume = 0;
let fadeFrame = 0;
let fadeTimer = 0;
const failedAt = new Map(); // src -> time of last failure
const diagnosed = new Map(); // src -> { kind: "missing" | "playback", detail } (reported once)

// ---------- preferences ----------

function readMutedPref() {
  try { return localStorage.getItem(STORAGE_KEY) === "true"; } catch { return false; }
}

function writeMutedPref(value) {
  try { localStorage.setItem(STORAGE_KEY, String(value)); } catch { /* storage disabled */ }
}

// ---------- element ----------

function getAudio() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  audio.loop = false;
  setVolume(0);
  audio.addEventListener("ended", onEnded);
  audio.addEventListener("error", onMediaError);
  audio.addEventListener("playing", onPlaying);
  audio.addEventListener("pause", paint);
  return audio;
}

function setVolume(value) {
  volume = Math.min(1, Math.max(0, value));
  try { audio.volume = volume; } catch { /* iOS Safari: volume is read-only, fades become instant */ }
}

function cancelFade() {
  if (fadeFrame) cancelAnimationFrame(fadeFrame);
  clearTimeout(fadeTimer);
  fadeFrame = 0;
  fadeTimer = 0;
}

function fadeTo(target, duration, onDone) {
  cancelFade();
  const from = volume;
  if (duration <= 0 || from === target || document.hidden) {
    setVolume(target);
    onDone?.();
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    setVolume(from + (target - from) * t);
    if (t < 1) fadeFrame = requestAnimationFrame(step);
    else { fadeFrame = 0; clearTimeout(fadeTimer); onDone?.(); }
  };
  fadeFrame = requestAnimationFrame(step);
  // Safety net: rAF can stall (background tab, throttling); finish the fade regardless.
  fadeTimer = setTimeout(() => { if (fadeFrame) { cancelAnimationFrame(fadeFrame); fadeFrame = 0; setVolume(target); onDone?.(); } }, duration + 250);
}

// ---------- playlist logic ----------

const wantedPlaylist = () => CONTEXT_PLAYLIST[context] || "menu";

function isFailed(t) {
  const at = failedAt.get(t.src);
  return at !== undefined && Date.now() - at < RETRY_FAILED_AFTER_MS;
}

/** Next track of a playlist: random, never the one that just played if there's a choice. */
function pickTrack(id) {
  const list = PLAYLISTS[id]?.tracks || [];
  const pool = list.filter((t) => !isFailed(t));
  if (!pool.length) return null;
  const choices = pool.length > 1 ? pool.filter((t) => t !== lastTrack) : pool;
  return PLAYLISTS[id].shuffle ? choices[Math.floor(Math.random() * choices.length)] : choices[0];
}

function shouldPlay() {
  return unlocked && !muted && !document.hidden;
}

function load(id, next) {
  const a = getAudio();
  generation += 1;
  playlistId = id;
  track = next;
  lastTrack = next;
  cancelFade();
  setVolume(0);
  a.loop = Boolean(PLAYLISTS[id].loop);
  a.src = next.src;
}

async function play() {
  const a = getAudio();
  const gen = generation;
  try {
    await a.play();
    if (gen !== generation || muted) return;
    fadeTo(DEFAULT_VOLUME, FADE_IN_MS);
  } catch (error) {
    if (gen !== generation) return;
    if (error?.name === "NotAllowedError") armUnlock();
    else if (error?.name !== "AbortError") failTrack(gen, error?.message);
  } finally {
    paint();
  }
}

/** Brings playback in line with the current context. Idempotent. */
function sync() {
  if (!shouldPlay()) { paint(); return; }
  const a = getAudio();
  const want = wantedPlaylist();
  if (switching) return;
  if (playlistId === want && track && !isFailed(track)) {
    if (a.paused) play();
    else fadeTo(DEFAULT_VOLUME, FADE_IN_MS / 2);
    paint();
    return;
  }
  const next = pickTrack(want);
  const start = () => {
    switching = false;
    if (!next) {
      // Every file of this context failed: stay silent here. Other contexts still work.
      stopElement();
      playlistId = want;
      track = null;
      paint();
      return;
    }
    if (!shouldPlay() || wantedPlaylist() !== want) { sync(); return; }
    load(want, next);
    play();
  };
  if (track && !a.paused) {
    // Fade the current track out completely before the next one starts.
    switching = true;
    fadeTo(0, FADE_OUT_MS, () => { a.pause(); start(); });
  } else {
    start();
  }
}

function stopElement() {
  if (!audio) return;
  cancelFade();
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

function failTrack(gen, reason = "") {
  if (gen !== generation || !track) return;
  failedAt.set(track.src, Date.now());
  diagnose(track, reason);
  track = null;
  generation += 1;
  stopElement();
  sync();
}

/** Contexts that would play this file (for diagnostics). */
function contextsUsing(t) {
  return Object.entries(CONTEXT_PLAYLIST)
    .filter(([, id]) => PLAYLISTS[id]?.tracks.includes(t))
    .map(([ctx, id]) => (ctx === "avg" && id !== "avg" ? "avg (temporary fallback)" : ctx));
}

/**
 * Works out why a file failed and reports it once, with the fix. A static host that serves
 * index.html for unknown paths (Vercel does) answers a missing MP3 with "200 text/html", which
 * the browser only reports as "media error 4"; checking the response tells the two apart.
 */
async function diagnose(t, reason) {
  if (diagnosed.has(t.src)) return;
  diagnosed.set(t.src, { kind: "playback", detail: reason });
  let kind = "playback";
  let detail = reason;
  try {
    const res = await fetch(t.src, { method: "HEAD", cache: "no-store" });
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || !/^audio\/|application\/octet-stream/.test(type)) {
      kind = "missing";
      detail = `server answered ${res.status} ${type || "(no content-type)"}, not an audio file`;
    }
  } catch { /* offline: keep the media error */ }
  diagnosed.set(t.src, { kind, detail });
  const used = contextsUsing(t).join(", ");
  if (kind === "missing") {
    console.warn(`[music] MISSING FILE: ${t.src} ("${t.title}"): ${detail}. Add the MP3 at exactly that path and redeploy (see AUDIO_LICENSES.md). Silent until then: ${used}. Other music is unaffected.`);
  } else {
    console.warn(`[music] Could not play ${t.src} ("${t.title}")${detail ? `: ${detail}` : ""}. Will retry in ${RETRY_FAILED_AFTER_MS / 1000}s. Affects: ${used}.`);
  }
}

/** What the music manager knows right now; handy from the browser console. */
export function getMusicDiagnostics() {
  return {
    context,
    playlist: playlistId,
    playing: Boolean(audio && !audio.paused && track),
    track: track?.src || null,
    muted,
    unlocked,
    avgUsesFallback: AVG_USES_FALLBACK,
    problems: [...diagnosed].map(([src, d]) => ({ src, ...d }))
  };
}

// ---------- media events ----------

function onEnded() {
  // Looping playlists loop natively; this handles the alternating menu playlist.
  track = null;
  if (document.hidden) pausedForHidden = true;
  sync();
}

function onMediaError() {
  if (!audio?.getAttribute("src")) return;
  failTrack(generation, audio.error ? `media error ${audio.error.code}` : "");
}

function onPlaying() {
  disarmUnlock();
  paint();
}

function onVisibilityChange() {
  if (!audio) return;
  if (document.hidden) {
    if (!audio.paused) {
      pausedForHidden = true;
      cancelFade();
      audio.pause();
    }
  } else if (pausedForHidden) {
    pausedForHidden = false;
    sync();
  }
}

// ---------- autoplay unlock ----------

function onUnlockGesture(event) {
  if (button && button.contains(event.target)) return;
  if (event.type === "keydown" && event.key === "Escape") return;
  if (event.type === "pointerdown" && event.pointerType && event.pointerType !== "mouse") return;
  unlocked = true;
  if (muted) { disarmUnlock(); paint(); return; }
  sync();
}

function armUnlock() {
  if (unlockArmed) return;
  unlockArmed = true;
  UNLOCK_EVENTS.forEach((type) => document.addEventListener(type, onUnlockGesture, { capture: true, passive: true }));
}

function disarmUnlock() {
  if (!unlockArmed) return;
  unlockArmed = false;
  UNLOCK_EVENTS.forEach((type) => document.removeEventListener(type, onUnlockGesture, { capture: true }));
}

// ---------- control button ----------

function currentState() {
  if (muted) return "muted";
  if (audio && !audio.paused && track) return "playing";
  if (playlistId === wantedPlaylist() && !track && unlocked && !switching) return "unavailable";
  return "ready";
}

function paint() {
  if (!button) return;
  const state = currentState();
  const label = {
    muted: "Unmute background music",
    unavailable: "Background music unavailable for this screen (missing audio file)",
    playing: `Mute background music${track ? ` (now playing: ${track.title})` : ""}`,
    ready: "Mute background music"
  }[state];
  button.dataset.musicState = state;
  button.dataset.musicContext = context;
  button.dataset.musicPlaylist = playlistId || "";
  button.dataset.track = state === "playing" && track ? track.src : "";
  button.setAttribute("aria-label", label);
  button.title = label;
}

function onButtonClick() {
  muted = !muted;
  writeMutedPref(muted);
  if (muted) {
    const a = audio;
    switching = false;
    fadeTo(0, FADE_OUT_MS / 2, () => { if (muted && a) a.pause(); paint(); });
  } else {
    unlocked = true;
    disarmUnlock();
    sync();
  }
  paint();
}

// ---------- public API ----------

export function initMusicControl() {
  if (initialized) return;
  initialized = true;
  button = document.getElementById("soundToggle");
  button?.addEventListener("click", onButtonClick);
  document.addEventListener("visibilitychange", onVisibilityChange);
  getAudio();
  armUnlock();
  paint();
}

/**
 * Selects what should be playing: "menu", or a difficulty id ("easy" | "avg" | "mentalist").
 * Safe to call repeatedly; the same context (or one mapped to the same playlist) continues.
 */
export function setMusicContext(next) {
  const resolved = Object.hasOwn(CONTEXT_PLAYLIST, next) ? next : "menu";
  if (resolved === "avg" && context !== "avg") console.info("[music] AVG has no track yet: using the menu playlist as a temporary fallback.");
  context = resolved;
  sync();
}

export const getMusicContext = () => context;

/** Call from any user gesture (e.g. Play): unlocks autoplay and starts the current context. */
export function startBackgroundMusic() {
  unlocked = true;
  sync();
}

export function isMusicMuted() {
  return muted;
}

/** Tears down all listeners and releases the audio element. */
export function destroyMusicControl() {
  if (!initialized) return;
  initialized = false;
  disarmUnlock();
  cancelFade();
  button?.removeEventListener("click", onButtonClick);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  if (audio) {
    audio.removeEventListener("ended", onEnded);
    audio.removeEventListener("error", onMediaError);
    audio.removeEventListener("playing", onPlaying);
    audio.removeEventListener("pause", paint);
    stopElement();
    audio = null;
  }
  button = null;
}
