// Level sets per difficulty, and round building with self-verification.
//
// Each difficulty has its own level list in shared/levels/<difficulty>.js. A level is data:
// a challenge type (shared/challenges) + params + copy. Round timing and lives come from
// shared/difficulties.js, never from the level or the client.
//
// buildRound() generates a round and then PROVES it is fair before anyone sees it:
//   * the deadline is exactly the difficulty's time limit
//   * at least MIN_ANSWER_WINDOW_MS remains after the answer becomes possible
//   * the reference solution validates as correct (or, for "do nothing" rounds, the timeout does)
//   * among the challenge's candidate answers exactly one is correct (zero for "do nothing")
// A round that fails any check is regenerated; a level that keeps failing throws.
import { getChallenge } from "./challenges/index.js";
import { MIN_ANSWER_WINDOW_MS } from "./challenges/common.js";
import { makeVaultCode } from "./challenges/memory.js";
import { DEFAULT_DIFFICULTY, DIFFICULTIES, getDifficulty } from "./difficulties.js";
import avg from "./levels/avg.js";
import easy from "./levels/easy.js";
import mentalist from "./levels/mentalist.js";

const SOURCES = { easy, avg, mentalist };

function freezeDeep(obj) {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj)) freezeDeep(v);
  }
  return obj;
}

export const LEVEL_SETS = Object.fromEntries(
  Object.keys(DIFFICULTIES).map((id) => [
    id,
    freezeDeep(SOURCES[id].map((level, i) => ({ ...level, id: `${id}-${i + 1}`, number: i + 1, difficulty: id, params: level.params || {} })))
  ])
);

for (const [id, set] of Object.entries(LEVEL_SETS)) {
  if (set.length !== DIFFICULTIES[id].levels) throw new Error(`${id}: ${set.length} levels defined, config says ${DIFFICULTIES[id].levels}`);
}

export function getLevels(difficulty = DEFAULT_DIFFICULTY) {
  const set = LEVEL_SETS[difficulty];
  if (!set) throw new Error(`Unknown difficulty: ${difficulty}`);
  return set;
}

export function levelCount(difficulty = DEFAULT_DIFFICULTY) {
  return getLevels(difficulty).length;
}

export function getLevel(difficulty, number) {
  return getLevels(difficulty)[number - 1];
}

export function levelMeta(level) {
  const d = getDifficulty(level.difficulty);
  return {
    number: level.number,
    name: level.text.type,
    difficulty: d.id,
    difficultyName: d.name,
    tier: d.id,
    tierLabel: d.short,
    count: d.levels
  };
}

/** Levels Last One Standing replays after the regular set (the difficulty's last five). */
export function overtimeLevels(difficulty) {
  const n = levelCount(difficulty);
  return Array.from({ length: Math.min(5, n) }, (_, i) => n - Math.min(5, n) + i + 1);
}

/** Hard cap on Last One Standing rounds, so a match always ends. */
export function maxSurvivalRounds(difficulty) {
  return levelCount(difficulty) + 15;
}

const PROBE_LATENCY_MS = 40;

function check(challenge, ctx, sub) {
  return challenge.validate({ ...ctx, submission: sub.submission, elapsedMs: sub.atMs, clientElapsedMs: sub.atMs, latencyMs: PROBE_LATENCY_MS });
}

/** Returns null when a generated round is fair, otherwise a description of the problem. */
export function verifyRound(challenge, round, timeLimitMs) {
  const ctx = { key: round.key, spec: round.spec };
  if (round.durationMs !== timeLimitMs) return `duration ${round.durationMs} != ${timeLimitMs}`;
  if (!(round.minWindowMs >= 0) || round.minWindowMs > timeLimitMs - MIN_ANSWER_WINDOW_MS) return `answer window too short (opens at ${round.minWindowMs})`;
  const solve = challenge.solve(ctx);
  const timeout = challenge.timeout(ctx);
  if (solve) {
    if (solve.atMs < round.minWindowMs || solve.atMs > timeLimitMs - 500) return "solution timing outside the window";
    const v = check(challenge, ctx, solve);
    if (!v.valid || !v.correct) return "reference solution is not accepted";
    if (timeout.correct) return "doing nothing is also correct";
  } else if (!timeout.correct) {
    return "no solution and the timeout is not correct";
  }
  const candidates = challenge.candidates(ctx);
  const correct = candidates.map((c) => check(challenge, ctx, c)).filter((v) => v.valid && v.correct).length;
  const expected = solve ? 1 : 0;
  if (correct !== expected) return `${correct} candidate answers are correct (expected ${expected})`;
  return null;
}

const MAX_ATTEMPTS = 25;

/**
 * Generates a verified round for a level.
 * @param level   a level from getLevels()
 * @param opts.rng       random source
 * @param opts.ramp      extra difficulty for overtime rounds (0 = normal)
 * @param opts.memory    facts remembered from earlier rounds of this match (e.g. vault code)
 * @returns { challenge, spec, key, durationMs, minWindowMs, remember }
 */
export function buildRound(level, { rng, ramp = 0, memory = {} } = {}) {
  const difficulty = getDifficulty(level.difficulty);
  const timeLimitMs = difficulty.seconds * 1000;
  const challenge = getChallenge(level.type);
  let lastProblem = "";
  for (let attemptNo = 0; attemptNo < MAX_ATTEMPTS; attemptNo += 1) {
    const round = challenge.generate({ level, rng, difficulty: ramp, timeLimitMs, memory });
    if (level.plantVault) {
      const code = makeVaultCode(rng);
      round.spec = { ...round.spec, banner: { label: "VAULT CODE", value: code.split("").join(" "), note: "REMEMBER IT. YOU WILL NEED IT LATER." } };
      round.remember = { ...(round.remember || {}), vault: code };
    }
    lastProblem = verifyRound(challenge, round, timeLimitMs);
    if (!lastProblem) return { challenge, remember: null, ...round };
  }
  throw new Error(`Level ${level.id} could not produce a fair round: ${lastProblem}`);
}
