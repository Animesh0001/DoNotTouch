// Solo training engine. Plays the 15 shared levels locally, using the same challenge
// generators, validators and scoring as the multiplayer server.
//
// Fixes over the original engine: every timer is tracked and cancelled by stopGame()
// (stale "wait"/"decoy" timers used to mutate later rounds, and leaving mid-feedback still
// jumped to the results screen), and the "do nothing" round can now actually be won.
import { buildRound, LEVEL_COUNT, LEVELS, levelMeta } from "../shared/levels.js";
import { START_LIVES } from "../shared/protocol.js";
import { pointsFor } from "../shared/scoring.js";
import { runRound } from "./round.js";
import { sfx } from "./sfx.js";
import * as hud from "./ui/hud.js";

const INTRO_MS = 1300;
const INTRO_LONG_MS = 3600;
const RESULT_MS = 1350;

const state = {
  running: false,
  index: 0,
  score: 0,
  lives: START_LIVES,
  correct: 0,
  mistakes: 0,
  outcomes: new Map(),
  timers: new Set(),
  round: null,
  onFinish: null,
  lastTier: null
};

function later(fn, ms) {
  const t = setTimeout(() => {
    state.timers.delete(t);
    if (state.running) fn();
  }, ms);
  state.timers.add(t);
}

function clearAll() {
  for (const t of state.timers) clearTimeout(t);
  state.timers.clear();
  state.round?.destroy();
  state.round = null;
}

const plan = LEVELS.map((l) => ({ tier: l.tier }));

function paintHud() {
  hud.setScore(state.score);
  hud.setLives(state.lives);
  hud.setProgress(plan, state.index, state.outcomes);
}

function playLevel() {
  const level = LEVELS[state.index];
  const meta = levelMeta(level);
  hud.setLevel(meta, state.index, LEVEL_COUNT);
  paintHud();
  hud.feedback("GET READY…");
  hud.paintTimer(0, 1);
  document.getElementById("actionArea").textContent = "";
  const tierChanged = state.lastTier && state.lastTier !== level.tier;
  state.lastTier = level.tier;
  hud.showOverlay({ level: meta, intro: level.intro || null, kicker: tierChanged ? `DIFFICULTY UP · LEVEL ${String(level.number).padStart(2, "0")}` : null });
  if (tierChanged) sfx.levelUp();
  later(() => {
    hud.hideOverlay();
    startChallenge(level);
  }, level.intro ? INTRO_LONG_MS : INTRO_MS);
}

function startChallenge(level) {
  const generated = buildRound(level, { rng: Math.random });
  const startsAt = Date.now();
  const deadline = startsAt + generated.durationMs;
  let settled = false;

  const settle = (verdict, remainingMs) => {
    if (settled || !state.running) return null;
    settled = true;
    const points = pointsFor({ correct: verdict.correct, tier: level.tier, remainingMs, bonus: verdict.bonus });
    if (verdict.correct) {
      state.score += points;
      state.correct += 1;
    } else {
      state.lives -= 1;
      state.mistakes += 1;
    }
    state.outcomes.set(state.index, verdict.correct);
    paintHud();
    later(advance, RESULT_MS);
    return { correct: verdict.correct, reason: verdict.reason, points };
  };

  state.round = runRound({
    round: { roundId: `solo-${state.index}`, spec: generated.spec, startsAt, deadline, modifier: null },
    clock: Date.now,
    onSubmit: (answer, clientElapsedMs) => {
      const now = Date.now();
      const v = generated.challenge.validate({ key: generated.key, spec: generated.spec, submission: answer, elapsedMs: now - startsAt, clientElapsedMs, latencyMs: 0 });
      if (!v.valid) return null;
      return settle(v, deadline - now);
    },
    onExpire: () => {
      const t = generated.challenge.timeout({ key: generated.key, spec: generated.spec });
      const result = settle({ ...t, bonus: null }, 0);
      if (result) state.round?.showResult({ ...result, timedOut: true });
    }
  });
}

function advance() {
  state.round?.destroy();
  state.round = null;
  if (state.lives <= 0 || state.index >= LEVEL_COUNT - 1) return finish();
  state.index += 1;
  playLevel();
}

function finish() {
  const onFinish = state.onFinish;
  const result = {
    score: state.score,
    lives: state.lives,
    correct: state.correct,
    mistakes: state.mistakes,
    levelsCleared: state.correct,
    completed: state.lives > 0
  };
  stopGame();
  onFinish?.(result);
}

export function startGame(onFinish) {
  stopGame();
  Object.assign(state, { running: true, index: 0, score: 0, lives: START_LIVES, correct: 0, mistakes: 0, outcomes: new Map(), onFinish, lastTier: null });
  hud.resetBoard();
  hud.setHeader({ label: ["SOLO TRAINING", "RED ALERT"] });
  hud.setSidebarMode(false);
  hud.setFooterNote("DON'T BLINK.");
  playLevel();
}

export function stopGame() {
  state.running = false;
  clearAll();
  hud.hideOverlay();
}

export function isSoloRunning() {
  return state.running;
}
