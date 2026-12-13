// Final standings for each mode.
import { MODES } from "../../shared/modes.js";

const eliminatedKey = (p) => (p.alive ? Number.POSITIVE_INFINITY : (p.eliminatedRound ?? -1));

function compare(modeId) {
  if (MODES[modeId]?.elimination) {
    // Last One Standing: survivors first, then whoever lasted longest, then lives, then score.
    return (a, b) => (a.left - b.left) || (eliminatedKey(b) - eliminatedKey(a)) || (b.lives - a.lives) || (b.score - a.score);
  }
  // Classic / Chaos: score, then accuracy.
  return (a, b) => (a.left - b.left) || (b.score - a.score) || (b.correct - a.correct) || (a.mistakes - b.mistakes);
}

/**
 * @param {string} modeId
 * @param {Iterable<{id,name,score,lives,alive,correct,mistakes,eliminatedRound,left}>} players
 * @returns {{rankings: object[], winnerIds: string[]}}
 */
export function rankPlayers(modeId, players) {
  const cmp = compare(modeId);
  const list = [...players].map((p) => ({ ...p, left: p.left ? 1 : 0 })).sort(cmp);
  const rankings = [];
  list.forEach((p, i) => {
    const tied = i > 0 && cmp(list[i - 1], p) === 0;
    const rank = tied ? rankings[i - 1].rank : i + 1;
    rankings.push({
      rank,
      id: p.id,
      name: p.name,
      score: p.score,
      lives: p.lives,
      alive: p.alive,
      correct: p.correct,
      mistakes: p.mistakes,
      eliminatedRound: p.eliminatedRound,
      bestReactionMs: p.bestReactionMs ?? null,
      left: Boolean(p.left)
    });
  });
  const winnerIds = rankings.filter((r) => r.rank === 1 && !r.left).map((r) => r.id);
  return { rankings, winnerIds };
}
