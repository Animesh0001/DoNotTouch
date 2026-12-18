// Level 12 — Reverse Psychology. Two buttons; the instruction's literal meaning points at
// one of them and the player must press the OTHER. With exactly two options every
// template has exactly one correct answer, however twisted the wording.
import { pick, shuffle } from "../rng.js";
import { COLOR_IDS, COLOR_NAMES, invalid, verdict } from "./common.js";

// `literal` is the button the sentence literally points to: "A" (the named colour) or "B".
const BASIC = [
  { lines: ["PRESS", "{A}."], literal: "A" },
  { lines: ["DON'T PRESS", "{A}."], literal: "B" },
  { lines: ["AVOID", "{A}."], literal: "B" },
  { lines: ["{A} IS", "THE SAFE ONE."], literal: "A" }
];
const TWISTED = [
  { lines: ["DO NOT AVOID", "{A}."], literal: "A" },
  { lines: ["{A} IS", "A TRAP."], literal: "B" },
  { lines: ["NEVER IGNORE", "{A}."], literal: "A" },
  { lines: ["IT'S DEFINITELY", "NOT {A}."], literal: "B" },
  { lines: ["DON'T NOT PRESS", "{A}."], literal: "A" },
  { lines: ["WHATEVER YOU DO,", "SKIP {A}."], literal: "B" }
];

export default {
  type: "opposite",

  generate({ level, rng, difficulty = 0, timeLimitMs }) {
    const [a, b] = shuffle(rng, COLOR_IDS).slice(0, 2);
    const pool = difficulty >= 1 || rng() < 0.6 ? [...BASIC, ...TWISTED] : BASIC;
    const template = pick(rng, pool);
    const fill = (s) => s.replace("{A}", COLOR_NAMES[a]);
    const literal = template.literal === "A" ? a : b;
    const answer = literal === a ? b : a;
    const buttons = shuffle(rng, [a, b]).map((id) => ({ id, color: id, label: COLOR_NAMES[id] }));
    return {
      spec: {
        ui: "choice",
        text: { ...level.text, title: fill(template.lines[0]), highlight: fill(template.lines[1]) },
        buttons
      },
      key: { answer, literal },
      durationMs: timeLimitMs,
      minWindowMs: 0
    };
  },

  validate({ key, spec, submission }) {
    const id = submission?.choice;
    if (typeof id !== "string" || !spec.buttons.some((b) => b.id === id)) return invalid();
    return id === key.answer
      ? verdict(true, "REVERSE PSYCHOLOGY MASTERED.")
      : verdict(false, "YOU DID WHAT IT SAID. THAT WAS THE TRAP.");
  },

  timeout() {
    return { correct: false, reason: "TIME'S UP. OVERTHOUGHT IT." };
  },

  solution({ key }) {
    return `PRESS ${COLOR_NAMES[key.answer]} (THE OPPOSITE OF ${COLOR_NAMES[key.literal]})`;
  },

  solve({ key }) {
    return { submission: { choice: key.answer }, atMs: 100 };
  },

  candidates({ spec }) {
    return spec.buttons.map((b) => ({ submission: { choice: b.id }, atMs: 100 }));
  }
};
