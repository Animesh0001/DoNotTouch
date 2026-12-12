// Background music controller.
//
// Self-contained and independent of the game engine: it owns exactly one HTML5 Audio
// element for the lifetime of the page, so changing screens or rounds never restarts it.
// Game sound effects (game.js / Web Audio) are not touched by anything in this file.
//
// To add music, drop licensed English-language MP3 files into assets/music/ using the
// names below (or edit this list). Missing or unsupported files are skipped silently.
const PLAYLIST = [
  { title: "Track 01", src: "assets/music/track-01.mp3" },
  { title: "Track 02", src: "assets/music/track-02.mp3" },
  { title: "Track 03", src: "assets/music/track-03.mp3" },
  { title: "Track 04", src: "assets/music/track-04.mp3" },
  { title: "Track 05", src: "assets/music/track-05.mp3" }
];

const STORAGE_KEY = "dpt-music-muted";
const DEFAULT_VOLUME = 0.25;
const FADE_IN_MS = 900;
const FADE_OUT_MS = 450;
// Events that count as a user gesture for browser autoplay policies.
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "keydown"];

let audio = null;          // the single shared Audio element
let button = null;
let initialized = false;
let muted = readMutedPref();
let unlocked = false;      // true after the first intentional user interaction
let unlockArmed = false;
let unavailable = false;   // true when no track can be played
let currentIndex = -1;
let lastIndex = -1;
let attempt = 0;           // increments per track load; stale callbacks compare against it
let failedAttempt = -1;
let pausedForHidden = false;
let playPending = false;
let volume = 0;
let fadeFrame = 0;
const failed = new Set();

// ---------- preferences ----------

function readMutedPref() {
  try { return localStorage.getItem(STORAGE_KEY) === "true"; } catch { return false; }
}

function writeMutedPref(value) {
  try { localStorage.setItem(STORAGE_KEY, String(value)); } catch { /* storage disabled */ }
}

// ---------- audio element ----------

function getAudio() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "none";
  audio.loop = false;
  setVolume(0);
  audio.addEventListener("ended", onEnded);
  audio.addEventListener("error", onMediaError);
  audio.addEventListener("playing", onPlaying);
  audio.addEventListener("pause", paint);
  if (!audio.canPlayType || audio.canPlayType("audio/mpeg") === "") {
    markUnavailable("this browser cannot play MP3 audio");
  }
  return audio;
}

function setVolume(value) {
  volume = Math.min(1, Math.max(0, value));
  // iOS Safari ignores (but tolerates) volume changes; fades simply become instant there.
  try { audio.volume = volume; } catch { /* read-only on some platforms */ }
}

function cancelFade() {
  if (fadeFrame) cancelAnimationFrame(fadeFrame);
  fadeFrame = 0;
}

function fadeTo(target, duration, onDone) {
  cancelFade();
  const from = volume;
  // requestAnimationFrame does not run in hidden tabs, so jump straight to the target there.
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
    else { fadeFrame = 0; onDone?.(); }
  };
  fadeFrame = requestAnimationFrame(step);
}

// ---------- playlist ----------

function availableIndexes() {
  return PLAYLIST.map((_, i) => i).filter((i) => !failed.has(i));
}

// Random track, never the one that just played while there is any alternative.
function pickNextIndex() {
  const pool = availableIndexes();
  if (!pool.length) return -1;
  const choices = pool.length > 1 ? pool.filter((i) => i !== lastIndex) : pool;
  return choices[Math.floor(Math.random() * choices.length)];
}

function shouldPlay() {
  return unlocked && !muted && !unavailable && !document.hidden;
}

function loadTrack(index) {
  const a = getAudio();
  attempt += 1;
  playPending = false;
  currentIndex = index;
  lastIndex = index;
  cancelFade();
  setVolume(0);
  a.src = PLAYLIST[index].src;
}

async function resume() {
  const a = getAudio();
  const token = attempt;
  playPending = true;
  try {
    await a.play();
    if (token !== attempt || muted) return;
    fadeTo(DEFAULT_VOLUME, FADE_IN_MS);
  } catch (error) {
    if (token !== attempt) return;
    if (error?.name === "NotAllowedError") armUnlock();      // still blocked: wait for next gesture
    else if (error?.name === "AbortError") { /* interrupted by pause/src change */ }
    else failTrack(token, error?.message);
  } finally {
    if (token === attempt) playPending = false;
    paint();
  }
}

// Idempotent: starts music only if it should play and is not already playing.
function ensurePlaying() {
  if (!shouldPlay()) { paint(); return; }
  const a = getAudio();
  if (unavailable) return;
  if (currentIndex < 0 || failed.has(currentIndex)) {
    const next = pickNextIndex();
    if (next < 0) { markUnavailable("no playable tracks"); return; }
    loadTrack(next);
    resume();
  } else if (a.paused) {
    resume();
  } else {
    if (!playPending) fadeTo(DEFAULT_VOLUME, FADE_IN_MS); // e.g. unmuted mid fade-out
    paint();
  }
}

function failTrack(token, reason = "") {
  if (token !== attempt || token === failedAttempt || currentIndex < 0) return;
  failedAttempt = token;
  const track = PLAYLIST[currentIndex];
  failed.add(currentIndex);
  console.info(`[music] Skipping ${track.src}${reason ? ` (${reason})` : ""}.`);
  currentIndex = -1;
  if (!availableIndexes().length) {
    markUnavailable(`add licensed MP3 files to assets/music/`);
    return;
  }
  ensurePlaying();
}

function markUnavailable(reason) {
  if (unavailable) return;
  unavailable = true;
  cancelFade();
  if (audio) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  disarmUnlock();
  console.info(`[music] Background music unavailable: ${reason}. The game continues without it.`);
  paint();
}

// ---------- media events ----------

function onEnded() {
  currentIndex = -1;
  if (document.hidden) pausedForHidden = true;
  ensurePlaying();
}

function onMediaError() {
  if (!audio?.getAttribute("src")) return;
  failTrack(attempt, audio.error ? `media error ${audio.error.code}` : "");
}

function onPlaying() {
  disarmUnlock(); // playback succeeded: gesture listeners are no longer needed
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
    ensurePlaying();
  }
}

// ---------- autoplay unlock ----------

function onUnlockGesture(event) {
  // Let the music button decide for itself, so a first click on "mute" never blips audio.
  if (button && button.contains(event.target)) return;
  if (event.type === "keydown" && event.key === "Escape") return; // not an activation key
  if (event.type === "pointerdown" && event.pointerType && event.pointerType !== "mouse") return;
  unlocked = true;
  if (muted || unavailable) { disarmUnlock(); paint(); return; }
  ensurePlaying();
}

function armUnlock() {
  if (unlockArmed || unavailable) return;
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
  if (unavailable) return "unavailable";
  if (audio && !audio.paused && currentIndex >= 0) return "playing";
  return "ready";
}

function paint() {
  if (!button) return;
  const state = currentState();
  const track = currentIndex >= 0 ? PLAYLIST[currentIndex].title : "";
  const label = {
    muted: "Unmute background music",
    unavailable: "Background music unavailable",
    playing: `Mute background music${track ? ` (now playing: ${track})` : ""}`,
    ready: "Mute background music"
  }[state];
  button.dataset.musicState = state;
  button.setAttribute("aria-label", label);
  button.title = label;
  if (state === "playing" && track) button.dataset.track = track;
  else delete button.dataset.track;
}

function onButtonClick() {
  muted = !muted;
  writeMutedPref(muted);
  if (muted) {
    const a = audio;
    fadeTo(0, FADE_OUT_MS, () => { if (muted && a) a.pause(); });
  } else {
    unlocked = true; // this click is itself a user gesture
    disarmUnlock();
    ensurePlaying();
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

// Safe to call from any user gesture (e.g. Play Solo); does nothing if already playing.
export function startBackgroundMusic() {
  unlocked = true;
  ensurePlaying();
}

// Tears down all listeners and releases the audio element.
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
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    audio = null;
  }
  button = null;
}
