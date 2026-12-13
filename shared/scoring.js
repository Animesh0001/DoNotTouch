// Scoring rules. Only the server runs these (solo and multiplayer); base points per
// correct answer come from the difficulty (shared/difficulties.js).

export const MAX_REACTION_BONUS = 150;

// Same speed bonus as the original game: 10 points per second left on the clock.
export function speedBonus(remainingMs) {
  return Math.max(0, Math.ceil(Math.max(0, remainingMs) / 100));
}

// Reflex bonus: 150 points at <=150 ms, falling to 0 at ~600 ms.
export function reactionBonus(reactionMs) {
  if (!Number.isFinite(reactionMs)) return 0;
  const r = Math.max(0, reactionMs);
  return Math.max(0, Math.min(MAX_REACTION_BONUS, Math.round(MAX_REACTION_BONUS - (r - 150) / 3)));
}

/**
 * Points for a validated answer.
 * @param {{correct:boolean, base:number, remainingMs:number, bonus?:number|null}} r
 */
export function pointsFor({ correct, base, remainingMs, bonus = null }) {
  if (!correct) return 0;
  const extra = Number.isFinite(bonus) ? Math.max(0, Math.round(bonus)) : speedBonus(remainingMs);
  return base + extra;
}
