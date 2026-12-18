// Chaos Battle modifiers. The server picks one per player per round and sends it with a
// seed; the client derives any random visuals from that seed. Modifiers only change what a
// player sees (and, for SHORT FUSE, that player's own deadline). Answer validation always
// uses the round's canonical answer key, so one player's modifier never affects another's.

export const MODIFIERS = {
  mirror: { id: "mirror", label: "MIRROR", desc: "Your controls are flipped left-to-right." },
  fake: { id: "fake", label: "FAKE ORDERS", desc: "A fake order will flash up. Trust only the main panel." },
  shortfuse: { id: "shortfuse", label: "SHORT FUSE", desc: "Your timer is shorter this round." },
  static: { id: "static", label: "STATIC", desc: "Your screen glitches and shakes. Stay focused." }
};

export const MODIFIER_IDS = Object.keys(MODIFIERS);
export const SHORT_FUSE_FACTOR = 0.65;
// SHORT FUSE never cuts the window below this much time after the answer becomes possible.
export const SHORT_FUSE_MIN_WINDOW_MS = 2500;

export const FAKE_ORDERS = [
  "PRESS RED NOW!",
  "HIT ANY BUTTON!",
  "TIME'S UP — CLICK!",
  "PRESS THE LEFT ONE!",
  "GO GO GO!",
  "DON'T WAIT. PRESS!"
];

/** 80% chance of a modifier each round, never the same one twice in a row for a player. */
export function pickModifier(rng, previousId = null) {
  if (rng() < 0.2) return null;
  const pool = MODIFIER_IDS.filter((id) => id !== previousId);
  return pool[Math.floor(rng() * pool.length)];
}

/** A player's personal deadline (absolute ms) given the round's base deadline. */
export function modifiedDeadline({ modifierId, startsAt, durationMs, minWindowMs = 0 }) {
  if (modifierId !== "shortfuse") return startsAt + durationMs;
  const shortened = Math.round(durationMs * SHORT_FUSE_FACTOR);
  const floor = minWindowMs + SHORT_FUSE_MIN_WINDOW_MS;
  return startsAt + Math.min(durationMs, Math.max(shortened, floor));
}
