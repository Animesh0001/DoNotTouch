// Helpers shared by challenge types.
//
// Challenge contract (see ./index.js):
//   generate({ level, rng, difficulty }) -> { spec, key, durationMs, minWindowMs }
//       spec        public data the client renders (safe to send to players)
//       key         answer key; stays on the server in multiplayer
//       durationMs  answer window measured from the round start
//       minWindowMs earliest moment a correct answer is possible (used by SHORT FUSE)
//   validate({ key, spec, submission, elapsedMs, clientElapsedMs, latencyMs })
//       -> { valid:false } for malformed input, else { valid:true, correct, reason, bonus? }
//   timeout({ key, spec }) -> { correct, reason }   (what happens when nobody answers)
//   solution({ key, spec }) -> short text shown after the round

// A submission that reaches the server this long before a signal cannot be honest.
export const EARLY_TOLERANCE_MS = 60;
// Upper bound of latency we credit back when measuring reaction time.
export const MAX_LATENCY_CREDIT_MS = 300;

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
