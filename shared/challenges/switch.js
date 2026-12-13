// Attention switch: items appear one after another inside a coloured frame. The frame colour
// says which yes/no question applies. The player answers every item; one mistake fails.
//   red frame    → "ODD NUMBER?"
//   blue frame   → "VOWEL LETTER?"
//   yellow frame → "BIGGER THAN 5?"
// Submission: { answers: boolean[] } in item order.
import { pick, randInt, shuffle } from "../rng.js";
import { invalid, textBlock, verdict } from "./common.js";

const VOWELS = ["A", "E", "I", "O", "U"];
const CONSONANTS = ["B", "C", "D", "F", "G", "H", "K", "L", "M", "N", "P", "R", "S", "T", "V", "Z"];

export const SWITCH_RULES = {
  red: { label: "ODD NUMBER?", make: (rng) => { const n = randInt(rng, 1, 9); return { value: String(n), yes: n % 2 === 1 }; } },
  blue: { label: "VOWEL LETTER?", make: (rng) => { const yes = rng() < 0.5; return { value: pick(rng, yes ? VOWELS : CONSONANTS), yes }; } },
  yellow: { label: "BIGGER THAN 5?", make: (rng) => { const n = pick(rng, [1, 2, 3, 4, 6, 7, 8, 9]); return { value: String(n), yes: n > 5 }; } }
};
const RULE_ORDER = ["red", "blue", "yellow"];

export default {
  type: "switch",
  /** params.items: number of items; params.rules: how many frame rules are in play (2-3). */
  generate({ level, rng, timeLimitMs }) {
    const { items: count = 3, rules: ruleCount = 2 } = level.params;
    const frames = RULE_ORDER.slice(0, ruleCount);
    // Every rule in play appears at least once; the rest are random.
    const order = shuffle(rng, [...frames, ...Array.from({ length: Math.max(0, count - frames.length) }, () => pick(rng, frames))]).slice(0, count);
    const items = order.map((frame) => ({ frame, ...SWITCH_RULES[frame].make(rng) }));
    // Guarantee a mix of YES and NO so "always yes" never works.
    if (items.every((it) => it.yes) || items.every((it) => !it.yes)) {
      const i = randInt(rng, 0, items.length - 1);
      let guard = 0;
      while (items[i].yes === items[(i + 1) % items.length].yes && guard++ < 50) Object.assign(items[i], SWITCH_RULES[items[i].frame].make(rng));
    }
    return {
      spec: {
        ui: "switch",
        text: textBlock(level),
        rules: frames.map((f) => ({ frame: f, label: SWITCH_RULES[f].label })),
        items: items.map(({ frame, value }) => ({ frame, value }))
      },
      key: { answers: items.map((it) => it.yes) },
      durationMs: timeLimitMs,
      minWindowMs: 0
    };
  },
  validate({ key, submission }) {
    const answers = submission?.answers;
    if (!Array.isArray(answers) || answers.length !== key.answers.length || !answers.every((a) => typeof a === "boolean")) return invalid();
    const wrong = answers.findIndex((a, i) => a !== key.answers[i]);
    return wrong === -1 ? verdict(true, "PERFECT SWITCHING.") : verdict(false, `ITEM ${wrong + 1} WAS WRONG — CHECK THE FRAME COLOUR.`);
  },
  timeout() {
    return { correct: false, reason: "TIME'S UP." };
  },
  solution({ key }) {
    return key.answers.map((a) => (a ? "YES" : "NO")).join(" · ");
  },
  solve({ key }) {
    return { submission: { answers: [...key.answers] }, atMs: 0 };
  },
  candidates({ key }) {
    const out = [{ submission: { answers: [...key.answers] }, atMs: 0 }];
    key.answers.forEach((_, i) => out.push({ submission: { answers: key.answers.map((a, j) => (i === j ? !a : a)) }, atMs: 0 }));
    return out;
  }
};
