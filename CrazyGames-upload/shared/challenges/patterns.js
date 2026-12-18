// Pattern challenges: continue a visual cycle, or find the next number in a sequence.
// Ambiguity guard for numbers: every rule family the game knows is fitted against the
// terms shown, and the round is only accepted when all fitting families agree on the answer.
import { pick, randInt, shuffle } from "../rng.js";
import { textBlock } from "./common.js";
import { attempt, COLOR_NAMES, COLORS, pickOneType, publicOptions, SHAPE_NAMES, SHAPES, shape, toOptions } from "./kit.js";

// ---------- pattern: visual cycles ----------

/**
 * params.kind: "colors2" | "colors3" | "shapes3" | "dual" (shape cycle of 3 + colour cycle of 2)
 * Shows at least two full periods (so the rule is fixed) and asks for the next element.
 */
export const pattern = pickOneType("pattern", ({ level, rng }) => {
  const { kind = "colors2" } = level.params;
  let shapeCycle = [pick(rng, SHAPES)];
  let colorCycle = [pick(rng, COLORS)];
  if (kind === "colors2") colorCycle = shuffle(rng, COLORS).slice(0, 2);
  if (kind === "colors3") colorCycle = shuffle(rng, COLORS).slice(0, 3);
  if (kind === "shapes3") shapeCycle = shuffle(rng, SHAPES).slice(0, 3);
  if (kind === "dual") {
    shapeCycle = shuffle(rng, SHAPES).slice(0, 3);
    colorCycle = shuffle(rng, COLORS).slice(0, 2);
  }
  const period = Math.max(shapeCycle.length, colorCycle.length);
  // dual: 6-long joint period; show 7 so both cycles repeat at least twice.
  const shown = kind === "dual" ? 7 : period * 2 + randInt(rng, 0, period - 1);
  const at = (i) => ({ shape: shapeCycle[i % shapeCycle.length], color: colorCycle[i % colorCycle.length] });
  const terms = Array.from({ length: shown }, (_, i) => at(i));
  const answer = at(shown);
  const key = (it) => `${it.shape}:${it.color}`;
  const values = new Map([[key(answer), answer]]);
  const addDecoy = (it) => { if (values.size < 4 && !values.has(key(it))) values.set(key(it), it); };
  // Decoys: the element that would follow if one cycle were misread.
  addDecoy(at(shown + 1));
  addDecoy(at(shown - 1));
  addDecoy({ shape: answer.shape, color: pick(rng, colorCycle.length > 1 ? colorCycle : COLORS) });
  addDecoy({ shape: pick(rng, shapeCycle.length > 1 ? shapeCycle : SHAPES), color: answer.color });
  let guard = 0;
  while (values.size < 4 && guard++ < 100) addDecoy({ shape: pick(rng, shapeCycle.length > 1 ? shapeCycle : SHAPES), color: pick(rng, colorCycle.length > 1 ? colorCycle : COLORS) });
  const options = toOptions(rng, shuffle(rng, [...values.values()]), (it) => ({ token: shape(it.shape, it.color) }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      prompt: "WHAT COMES NEXT?",
      optionStyle: "tiles",
      stages: [{ at: 0, until: null, token: { t: "row", items: [...terms.map((it) => shape(it.shape, it.color)), { t: "q" }] } }],
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === answer).id,
    solution: `${COLOR_NAMES[answer.color]} ${SHAPE_NAMES[answer.shape]}`,
    right: "PATTERN CRACKED.",
    wrong: "THE CYCLE SAYS OTHERWISE."
  };
});

// ---------- numseq: number sequences ----------

const diffs = (t) => t.slice(1).map((v, i) => v - t[i]);
const constant = (arr) => arr.length > 0 && arr.every((v) => v === arr[0]);

/** Rule families: each returns the predicted next term if the shown terms fit it, else null. */
export const SEQUENCE_FAMILIES = {
  arithmetic(t) {
    const d = diffs(t);
    return constant(d) ? t.at(-1) + d[0] : null;
  },
  geometric(t) {
    if (t.some((v) => v === 0)) return null;
    const r = t[1] / t[0];
    if (!Number.isInteger(r) || r === 1) return null;
    return t.every((v, i) => i === 0 || v === t[i - 1] * r) ? t.at(-1) * r : null;
  },
  secondDifference(t) {
    const d = diffs(t);
    const d2 = diffs(d);
    return t.length >= 4 && constant(d2) ? t.at(-1) + d.at(-1) + d2[0] : null;
  },
  linearRecurrence(t) {
    // next = r * prev + c with integer r, c (covers "double plus one" etc.)
    if (t.length < 4 || t[1] === t[0]) return null;
    const r = (t[2] - t[1]) / (t[1] - t[0]);
    if (!Number.isInteger(r)) return null;
    const c = t[1] - r * t[0];
    return t.every((v, i) => i === 0 || v === r * t[i - 1] + c) ? r * t.at(-1) + c : null;
  },
  fibonacci(t) {
    if (t.length < 4) return null;
    return t.every((v, i) => i < 2 || v === t[i - 1] + t[i - 2]) ? t.at(-1) + t.at(-2) : null;
  },
  interleaved(t) {
    // Two arithmetic sequences on alternate positions; needs 3+ terms of each.
    if (t.length < 6) return null;
    const odd = t.filter((_, i) => i % 2 === 0);
    const even = t.filter((_, i) => i % 2 === 1);
    if (!constant(diffs(odd)) || !constant(diffs(even))) return null;
    const next = t.length % 2 === 0 ? odd : even;
    return next.at(-1) + diffs(next)[0];
  }
};

/** Every prediction from a family that fits the shown terms. */
export function sequencePredictions(terms) {
  const out = new Set();
  for (const fit of Object.values(SEQUENCE_FAMILIES)) {
    const p = fit(terms);
    if (p !== null && Number.isFinite(p)) out.add(p);
  }
  return out;
}

const GENERATORS = {
  arith: (rng) => { const a = randInt(rng, 1, 20); const d = randInt(rng, 2, 9); return Array.from({ length: 5 }, (_, i) => a + i * d); },
  descending: (rng) => { const a = randInt(rng, 50, 95); const d = randInt(rng, 3, 9); return Array.from({ length: 5 }, (_, i) => a - i * d); },
  geom: (rng) => { const a = randInt(rng, 1, 5); const r = pick(rng, [2, 3]); return Array.from({ length: r === 3 ? 4 : 5 }, (_, i) => a * r ** i); },
  squares: (rng) => { const s = randInt(rng, 1, 5); return Array.from({ length: 5 }, (_, i) => (s + i) ** 2); },
  incdiff: (rng) => { let v = randInt(rng, 1, 10); let d = randInt(rng, 1, 4); const step = randInt(rng, 1, 3); return Array.from({ length: 5 }, (_, i) => { if (i > 0) { v += d; d += step; } return v; }); },
  interleave: (rng) => { const a = randInt(rng, 1, 9); const da = randInt(rng, 2, 5); const b = randInt(rng, 20, 40); const db = -randInt(rng, 1, 4); return Array.from({ length: 6 }, (_, i) => (i % 2 === 0 ? a + (i / 2) * da : b + ((i - 1) / 2) * db)); },
  fib: (rng) => { const t = [randInt(rng, 1, 5), randInt(rng, 2, 7)]; while (t.length < 6) t.push(t.at(-1) + t.at(-2)); return t; },
  doublePlus: (rng) => { const c = randInt(rng, 1, 3); const t = [randInt(rng, 1, 4)]; while (t.length < 5) t.push(t.at(-1) * 2 + c); return t; }
};

export const SEQUENCE_TIERS = {
  easy: ["arith", "descending", "geom"],
  avg: ["arith", "descending", "geom", "squares", "incdiff"],
  hard: ["incdiff", "interleave", "fib", "doublePlus", "squares"]
};

/** params.tier: easy | avg | hard */
export const numseq = pickOneType("numseq", ({ level, rng }) => {
  const { tier = "avg" } = level.params;
  const { terms, answer, family } = attempt(() => {
    const family = pick(rng, SEQUENCE_TIERS[tier]);
    const full = GENERATORS[family](rng);
    // Generators produce the shown terms; the true next term comes from the family itself.
    const shown = full;
    const preds = sequencePredictions(shown);
    if (preds.size !== 1) return null;
    const [answer] = [...preds];
    if (answer < 0 || answer > 999 || shown.some((v) => v < 0)) return null;
    return { terms: shown, answer, family };
  });
  // Decoys: off-by-one-step mistakes and the "plain arithmetic" guess.
  const d = diffs(terms);
  const set = new Set([answer]);
  for (const v of [terms.at(-1) + d.at(-1), answer + (d.at(-1) || 1), answer - 1, answer + 1, answer + 2, answer - 2]) {
    if (set.size < 4 && Number.isInteger(v) && v >= 0) set.add(v);
  }
  const options = toOptions(rng, shuffle(rng, [...set]), (n) => ({ label: String(n) }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      prompt: "WHICH NUMBER COMES NEXT?",
      optionStyle: "buttons",
      stages: [{ at: 0, until: null, token: { t: "row", items: [...terms.map((n) => ({ t: "num", n })), { t: "q" }] } }],
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === answer).id,
    solution: `${answer} (${familyLabel(family)})`,
    right: "SEQUENCE SOLVED.",
    wrong: "THAT BREAKS THE SEQUENCE."
  };
});

function familyLabel(family) {
  return {
    arith: "ADD THE SAME AMOUNT",
    descending: "SUBTRACT THE SAME AMOUNT",
    geom: "MULTIPLY EACH TIME",
    squares: "SQUARE NUMBERS",
    incdiff: "THE GAP GROWS STEADILY",
    interleave: "TWO SEQUENCES TAKING TURNS",
    fib: "ADD THE LAST TWO",
    doublePlus: "DOUBLE, THEN ADD"
  }[family];
}
