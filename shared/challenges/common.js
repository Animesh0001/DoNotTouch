// Helpers shared by challenge types.
//
// Challenge contract (see ./index.js):
//   generate({ level, rng, difficulty, timeLimitMs, memory })
//       -> { spec, key, durationMs, minWindowMs, remember? }
//       spec        public data the client renders (safe to send to players)
//       key         answer key; stays on the server
//       durationMs  answer window from the round start (always timeLimitMs)
//       minWindowMs earliest moment a correct answer is possible
//       remember    optional facts stored in the match memory for later rounds
//   validate({ key, spec, submission, elapsedMs, clientElapsedMs, latencyMs })
//       -> { valid:false } for malformed input, else { valid:true, correct, reason, bonus? }
//   timeout({ key, spec }) -> { correct, reason }   (what happens when nobody answers)
//   solution({ key, spec }) -> short text shown after the round
//   solve({ key, spec }) -> { submission, atMs } | null   (null = the right move is to do nothing)
//   candidates({ key, spec }) -> [{ submission, atMs }]   plausible answers; the round is
//       only sent to players if exactly one of them (the solution) is correct.

// A submission that reaches the server this long before a signal cannot be honest.
export const EARLY_TOLERANCE_MS = 60;
// Upper bound of latency we credit back when measuring reaction time.
export const MAX_LATENCY_CREDIT_MS = 300;
// Every round leaves at least this long to answer after the answer becomes possible.
export const MIN_ANSWER_WINDOW_MS = 2500;

export const COLOR_IDS = ["red", "blue", "green", "yellow"];
export const COLOR_NAMES = { red: "RED", blue: "BLUE", green: "GREEN", yellow: "YELLOW" };

export const invalid = () => ({ valid: false });
export const verdict = (correct, reason, bonus = null) => ({ valid: true, correct, reason, bonus });

export function clientElapsedOr(clientElapsedMs, fallback) {
  return Number.isFinite(clientElapsedMs) && clientElapsedMs >= 0 ? clientElapsedMs : fallback;
}

/**
 * True when an answer came in before a signal. The honest client reports its own elapsed
 * time; the server's clock adds a hard lower bound a modified client cannot get around.
 */
export function isEarly({ signalAt, elapsedMs, clientElapsedMs }) {
  const client = clientElapsedOr(clientElapsedMs, elapsedMs);
  return client < signalAt || elapsedMs < signalAt - EARLY_TOLERANCE_MS;
}

/**
 * Reaction time after a signal. Uses the client's measurement, but never more than
 * MAX_LATENCY_CREDIT_MS (or the measured latency) faster than the server observed.
 */
export function reactionTime({ signalAt, elapsedMs, clientElapsedMs, latencyMs = MAX_LATENCY_CREDIT_MS }) {
  const serverReaction = Math.max(0, elapsedMs - signalAt);
  const credit = Math.min(MAX_LATENCY_CREDIT_MS, Math.max(0, Number(latencyMs) || 0));
  const client = clientElapsedOr(clientElapsedMs, elapsedMs) - signalAt;
  return Math.max(0, Math.min(serverReaction, Math.max(client, serverReaction - credit)));
}

export function textBlock(level, overrides = {}) {
  return { ...level.text, ...overrides };
}

/** Latest moment an "answer becomes possible" event may happen in a round. */
export function latestOpen(timeLimitMs) {
  return timeLimitMs - MIN_ANSWER_WINDOW_MS;
}
