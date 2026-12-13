// Logic challenges built from small, unambiguous predicates over tiles that each have a
// shape, a colour and a number:
//   logic       — find the single tile matching one, two or three conditions
//   conditional — IF / ELSE IF / OTHERWISE rules applied to one tile
//   combine     — clues revealed one by one; only one tile satisfies all of them
// Every generator retries until exactly one tile (or one branch) matches.
import { pick, randInt, shuffle } from "../rng.js";
import { textBlock } from "./common.js";
import { attempt, COLOR_NAMES, COLORS, pickOneType, publicOptions, randomItem, SHAPE_NAMES, SHAPE_PLURAL, SHAPES, shape, toOptions } from "./kit.js";

const tileToken = (it) => shape(it.shape, it.color, it.n);
const tileOptions = (rng, items) => toOptions(rng, items, (it) => ({ token: tileToken(it) }));

// ---------- atoms (single facts about one tile) ----------

function atom(rng, kind) {
  switch (kind) {
    case "color": { const c = pick(rng, COLORS); return { text: `IT IS ${COLOR_NAMES[c]}`, test: (it) => it.color === c }; }
    case "notColor": { const c = pick(rng, COLORS); return { text: `IT IS NOT ${COLOR_NAMES[c]}`, test: (it) => it.color !== c }; }
    case "shape": { const s = pick(rng, SHAPES); return { text: `IT IS A ${SHAPE_NAMES[s]}`, test: (it) => it.shape === s }; }
    case "notShape": { const s = pick(rng, SHAPES); return { text: `IT IS NOT A ${SHAPE_NAMES[s]}`, test: (it) => it.shape !== s }; }
    case "even": return { text: "ITS NUMBER IS EVEN", test: (it) => it.n % 2 === 0 };
    case "odd": return { text: "ITS NUMBER IS ODD", test: (it) => it.n % 2 === 1 };
    case "gt": { const k = randInt(rng, 3, 6); return { text: `ITS NUMBER IS BIGGER THAN ${k}`, test: (it) => it.n > k }; }
    case "lt": { const k = randInt(rng, 4, 7); return { text: `ITS NUMBER IS SMALLER THAN ${k}`, test: (it) => it.n < k }; }
    default: throw new Error(kind);
  }
}

const unique = (items, pred) => {
  const hits = items.filter((it) => pred(it, items));
  return hits.length === 1 ? hits[0] : null;
};
const extreme = (group, item, which) => {
  if (!group.includes(item)) return false;
  const best = which === "max" ? Math.max(...group.map((g) => g.n)) : Math.min(...group.map((g) => g.n));
  return item.n === best && group.filter((g) => g.n === best).length === 1;
};

// ---------- logic: find the tile ----------

const LOGIC_TEMPLATES = {
  easy: [
    () => ({ text: "PRESS THE EVEN NUMBER.", pred: (it) => it.n % 2 === 0 }),
    () => ({ text: "PRESS THE ODD NUMBER.", pred: (it) => it.n % 2 === 1 }),
    () => ({ text: "PRESS THE BIGGEST NUMBER.", pred: (it, all) => extreme(all, it, "max") })
  ],
  avg: [
    (rng) => { const c = pick(rng, COLORS); const odd = rng() < 0.5; return { text: `THE ${COLOR_NAMES[c]} TILE WITH AN ${odd ? "ODD" : "EVEN"} NUMBER.`, pred: (it) => it.color === c && it.n % 2 === (odd ? 1 : 0) }; },
    (rng) => { const s = pick(rng, SHAPES); const k = randInt(rng, 4, 6); return { text: `THE ${SHAPE_NAMES[s]} WITH A NUMBER BIGGER THAN ${k}.`, pred: (it) => it.shape === s && it.n > k }; },
    (rng) => { const c = pick(rng, COLORS); const s = pick(rng, SHAPES); return { text: `THE ${COLOR_NAMES[c]} TILE THAT IS NOT A ${SHAPE_NAMES[s]}.`, pred: (it) => it.color === c && it.shape !== s }; },
    (rng) => { const s = pick(rng, SHAPES); return { text: `THE BIGGEST NUMBER AMONG THE ${SHAPE_PLURAL[s]}.`, pred: (it, all) => extreme(all.filter((g) => g.shape === s), it, "max") }; }
  ],
  mentalist: [
    (rng) => { const c = pick(rng, COLORS); const s = pick(rng, SHAPES); return { text: `THE EVEN NUMBER THAT IS NOT ${COLOR_NAMES[c]} AND NOT A ${SHAPE_NAMES[s]}.`, pred: (it) => it.n % 2 === 0 && it.color !== c && it.shape !== s }; },
    (rng) => { const c = pick(rng, COLORS); return { text: `THE SMALLEST ODD NUMBER THAT IS NOT ${COLOR_NAMES[c]}.`, pred: (it, all) => extreme(all.filter((g) => g.n % 2 === 1 && g.color !== c), it, "min") }; },
    (rng) => { const s = pick(rng, SHAPES); return { text: `THE TILE WHOSE NUMBER EQUALS HOW MANY ${SHAPE_PLURAL[s]} ARE SHOWN.`, pred: (it, all) => it.n === all.filter((g) => g.shape === s).length }; },
    (rng) => { const c = pick(rng, COLORS); return { text: `THE TILE WHOSE NUMBER IS DOUBLE THE ${COLOR_NAMES[c]} TILE'S NUMBER (THERE IS ONE ${COLOR_NAMES[c]} TILE).`, pred: (it, all) => { const ref = all.filter((g) => g.color === c); return ref.length === 1 && it !== ref[0] && it.n === ref[0].n * 2; } }; },
    (rng) => { const [c1, c2] = shuffle(rng, COLORS); return { text: `THE ${COLOR_NAMES[c1]} OR ${COLOR_NAMES[c2]} TILE WITH THE BIGGEST NUMBER.`, pred: (it, all) => extreme(all.filter((g) => g.color === c1 || g.color === c2), it, "max") }; }
  ],
  // Reversal: the words BIGGEST/SMALLEST are swapped, everything else is literal.
  reversal: [
    () => ({ text: "THE BIGGEST EVEN NUMBER.", pred: (it, all) => extreme(all.filter((g) => g.n % 2 === 0), it, "min") }),
    (rng) => { const c = pick(rng, COLORS); return { text: `THE SMALLEST NUMBER THAT IS NOT ${COLOR_NAMES[c]}.`, pred: (it, all) => extreme(all.filter((g) => g.color !== c), it, "max") }; },
    (rng) => { const s = pick(rng, SHAPES); return { text: `THE BIGGEST NUMBER THAT IS NOT A ${SHAPE_NAMES[s]}.`, pred: (it, all) => extreme(all.filter((g) => g.shape !== s), it, "min") }; },
    () => ({ text: "THE SMALLEST ODD NUMBER.", pred: (it, all) => extreme(all.filter((g) => g.n % 2 === 1), it, "max") })
  ]
};

/** params.tier: easy | avg | mentalist | reversal; params.count: number of tiles. */
export const logic = pickOneType("logic", ({ level, rng }) => {
  const { tier = "easy", count = 4 } = level.params;
  const { items, hit, text } = attempt(() => {
    const tpl = pick(rng, LOGIC_TEMPLATES[tier])(rng);
    const list = Array.from({ length: count }, () => randomItem(rng));
    const found = unique(list, tpl.pred);
    return found ? { items: list, hit: found, text: tpl.text } : null;
  });
  const options = tileOptions(rng, items);
  const reversal = tier === "reversal";
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      prompt: reversal ? `REVERSED WORLD: BIGGEST ↔ SMALLEST. ${text}` : text,
      optionStyle: "tiles",
      stages: [],
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === hit).id,
    solution: `${COLOR_NAMES[hit.color]} ${SHAPE_NAMES[hit.shape]} ${hit.n}`,
    right: reversal ? "YOU FLIPPED IT CORRECTLY." : "LOGIC CHECKS OUT.",
    wrong: reversal ? "YOU FORGOT THE REVERSAL." : "THAT TILE BREAKS A CONDITION."
  };
});

// ---------- conditional: IF / ELSE IF / OTHERWISE ----------

const OUTCOMES = ["ALPHA", "BRAVO", "CHARLIE", "DELTA"];
const SIMPLE = ["color", "shape", "even", "odd", "gt", "lt"];

function condition(rng, compound) {
  if (!compound) return atom(rng, pick(rng, SIMPLE));
  const [a, b] = [atom(rng, pick(rng, ["color", "shape", "notColor"])), atom(rng, pick(rng, ["even", "odd", "gt", "lt", "notShape"]))];
  return rng() < 0.65
    ? { text: `${a.text} AND ${b.text}`, test: (it) => a.test(it) && b.test(it) }
    : { text: `${a.text} OR ${b.text}`, test: (it) => a.test(it) || b.test(it) };
}

/** params.rules: number of IF rules before OTHERWISE; params.compound: AND/OR rules. */
export const conditional = pickOneType("conditional", ({ level, rng }) => {
  const { rules: ruleCount = 2, compound = false } = level.params;
  const targetBranch = randInt(rng, 0, ruleCount);
  const { rules, subject } = attempt(() => {
    const rs = Array.from({ length: ruleCount }, () => condition(rng, compound));
    const it = randomItem(rng);
    const branch = rs.findIndex((r) => r.test(it));
    const actual = branch === -1 ? ruleCount : branch;
    return actual === targetBranch ? { rules: rs, subject: it } : null;
  });
  const lines = rules.map((r, i) => `${i === 0 ? "IF" : "ELSE IF"} ${r.text} → ${OUTCOMES[i]}`);
  lines.push(`OTHERWISE → ${OUTCOMES[ruleCount]}`);
  const labels = OUTCOMES.slice(0, ruleCount + 1);
  const options = toOptions(rng, labels, (label) => ({ label }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      prompt: "APPLY THE FIRST RULE THAT MATCHES THIS TILE.",
      optionStyle: "buttons",
      stages: [{ at: 0, until: null, token: { t: "rules", lines, subject: tileToken(subject) } }],
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === labels[targetBranch]).id,
    solution: labels[targetBranch],
    right: "RULES APPLIED PERFECTLY.",
    wrong: "WRONG BRANCH. CHECK THE RULES IN ORDER."
  };
});

// ---------- combine: clue chain ----------

/** params.clues: number of clues; params.count: tiles; params.hideClues: clues vanish when tiles appear. */
export const combine = pickOneType("combine", ({ level, rng, timeLimitMs }) => {
  const { clues: clueCount = 2, count = 6, hideClues = false, clueMs = 1300 } = level.params;
  const built = attempt(() => {
    const target = randomItem(rng);
    const kinds = shuffle(rng, ["color", "notColor", "shape", "notShape", "even", "odd", "gt", "lt"]);
    const clues = [];
    for (const k of kinds) {
      if (clues.length === clueCount) break;
      const a = atom(rng, k);
      if (a.test(target)) clues.push(a);
    }
    if (clues.length < clueCount) return null;
    const items = [target];
    while (items.length < count) items.push(randomItem(rng));
    const all = (it) => clues.every((c) => c.test(it));
    if (items.filter(all).length !== 1) return null;
    // Every clue must matter: dropping any one leaves more than one candidate.
    for (let i = 0; i < clues.length; i += 1) {
      const others = clues.filter((_, j) => j !== i);
      if (items.filter((it) => others.every((c) => c.test(it))).length < 2) return null;
    }
    return { target, items: shuffle(rng, items), clues };
  });
  const step = Math.min(clueMs, Math.floor((timeLimitMs - 5500) / clueCount));
  const askAt = 300 + clueCount * step;
  const stages = built.clues.map((c, i) => ({ at: 300 + i * step, until: hideClues ? askAt : null, token: { t: "text", text: `CLUE ${i + 1}: ${c.text}.`, tone: "clue" } }));
  const options = tileOptions(rng, built.items);
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      watch: hideClues ? "MEMORISE EVERY CLUE. THEY WILL DISAPPEAR." : "READ EVERY CLUE…",
      prompt: "WHICH TILE MATCHES ALL THE CLUES?",
      optionStyle: "tiles",
      stages,
      askAt,
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === built.target).id,
    solution: `${COLOR_NAMES[built.target.color]} ${SHAPE_NAMES[built.target.shape]} ${built.target.n}`,
    right: "DEDUCTION COMPLETE.",
    wrong: "THAT TILE BREAKS A CLUE."
  };
});
