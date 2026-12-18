// Central difficulty configuration. The server reads these values to run every match
// (solo and multiplayer); the client only uses them for display. Change numbers here and
// nowhere else. Each difficulty's level list lives in shared/levels/<id>.js.

export const DIFFICULTIES = {
  easy: {
    id: "easy",
    key: "EASY_AS_FUCK",
    name: "EASY AS FUCK",
    short: "EASY",
    levels: 10,
    lives: 3,
    seconds: 15,
    points: 100, // base points per correct answer (plus the speed bonus)
    music: "easy",
    tagline: "Warm-up chaos. Learn the rules before they turn on you.",
    focus: ["Simple instructions", "Reaction", "Patterns", "Short memory"]
  },
  avg: {
    id: "avg", // internal id, kept so saved progress, unlock tokens and file paths still work
    key: "TOUGH_LUCK",
    name: "TOUGH LUCK",
    short: "TOUGH LUCK",
    levels: 12,
    lives: 3,
    seconds: 12,
    points: 150,
    music: "avg",
    tagline: "Two rules at once. Words that lie. Memory that matters.",
    focus: ["Multi-step rules", "Memory", "Misleading cues", "Logic"]
  },
  mentalist: {
    id: "mentalist",
    key: "MENTALIST",
    name: "MENTALIST",
    short: "MENTALIST",
    levels: 15,
    lives: 2,
    seconds: 15,
    points: 250,
    music: "mentalist",
    tagline: "Conditional logic, rule switches and memory across rounds. Two lives.",
    focus: ["Working memory", "Conditional logic", "Attention switching", "Prediction"]
  }
};

export const DIFFICULTY_IDS = Object.keys(DIFFICULTIES);
export const DEFAULT_DIFFICULTY = "easy";

export function getDifficulty(id) {
  const d = DIFFICULTIES[id];
  if (!d) throw new Error(`Unknown difficulty: ${id}`);
  return d;
}

export const isDifficulty = (id) => typeof id === "string" && Object.hasOwn(DIFFICULTIES, id);
