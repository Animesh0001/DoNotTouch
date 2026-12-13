// Game sound effects, synthesised with Web Audio.
//
// Completely separate from the background music controller (music.js): different output
// path, separate mute toggle and preference key. One AudioContext is shared for the
// whole page (the original created a new context per tone and never played anything).

const STORAGE_KEY = "dpt-sfx-muted";
const MASTER_VOLUME = 0.32;

let ctx = null;
let master = null;
let muted = readPref();
let button = null;

function readPref() {
  try { return localStorage.getItem(STORAGE_KEY) === "true"; } catch { return false; }
}

function writePref(value) {
  try { localStorage.setItem(STORAGE_KEY, String(value)); } catch { /* storage disabled */ }
}

function audio() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = MASTER_VOLUME;
      master.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** One enveloped oscillator note. `at` is seconds from now. */
function note(freq, { at = 0, dur = 0.1, type = "square", gain = 0.18, slide = null } = {}) {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  const env = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env);
  env.connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  click: () => note(520, { dur: 0.04, gain: 0.08 }),
  tick: () => note(880, { dur: 0.06, type: "sine", gain: 0.16 }),
  go: () => { note(660, { dur: 0.08, type: "sine" }); note(990, { at: 0.08, dur: 0.14, type: "sine" }); },
  signal: () => note(740, { dur: 0.07, type: "triangle", gain: 0.14 }),
  correct: () => { note(660, { dur: 0.09, type: "triangle" }); note(880, { at: 0.08, dur: 0.16, type: "triangle" }); },
  wrong: () => note(190, { dur: 0.28, type: "sawtooth", gain: 0.14, slide: 90 }),
  eliminated: () => { note(330, { dur: 0.18, type: "sawtooth", gain: 0.13 }); note(220, { at: 0.16, dur: 0.2, type: "sawtooth", gain: 0.13 }); note(110, { at: 0.34, dur: 0.4, type: "sawtooth", gain: 0.13, slide: 60 }); },
  levelUp: () => [440, 554, 659].forEach((f, i) => note(f, { at: i * 0.07, dur: 0.1, type: "triangle", gain: 0.12 })),
  victory: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => note(f, { at: i * 0.11, dur: i === 5 ? 0.45 : 0.12, type: "triangle", gain: 0.16 })),
  defeat: () => [392, 330, 262].forEach((f, i) => note(f, { at: i * 0.16, dur: 0.22, type: "triangle", gain: 0.13 })),
  join: () => note(600, { dur: 0.06, type: "sine", gain: 0.1, slide: 900 })
};

function paint() {
  if (!button) return;
  const label = muted ? "Unmute sound effects" : "Mute sound effects";
  button.dataset.sfxState = muted ? "muted" : "on";
  button.setAttribute("aria-label", label);
  button.title = label;
}

export function initSfxControl() {
  button = document.getElementById("sfxToggle");
  button?.addEventListener("click", () => {
    muted = !muted;
    writePref(muted);
    if (!muted) sfx.click();
    else if (ctx && ctx.state === "running") ctx.suspend().catch(() => {});
    paint();
  });
  paint();
}
