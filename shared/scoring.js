// Scoring rules. Solo mode runs these in the browser; in multiplayer only the server does.

export const TIERS = {
  easy: { id: "easy", label: "EASY", points: 100 },
  medium: { id: "medium", label: "MEDIUM", points: 150 },
  hard: { id: "hard", label: "HARD", points: 200 },
  extreme: { id: "extreme", label: "EXTREME", points: 300 }
};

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
 * @param {{correct:boolean, tier:string, remainingMs:number, bonus?:number|null}} r
 */
export function pointsFor({ correct, tier, remainingMs, bonus = null }) {
  if (!correct) return 0;
  const base = (TIERS[tier] || TIERS.easy).points;
  const extra = Number.isFinite(bonus) ? Math.max(0, Math.round(bonus)) : speedBonus(remainingMs);
  return base + extra;
}
