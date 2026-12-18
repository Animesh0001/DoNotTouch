// Memory challenges:
//   recall    — words flash one at a time (in misleading ink); then a question about their order
//   vault     — recall a code shown in an EARLIER round of the same match (cross-round memory)
//   symbolmap — a symbol→number key is shown then hidden; evaluate an expression with it
import { pick, randInt, shuffle } from "../rng.js";
import { latestOpen, textBlock } from "./common.js";
import { attempt, COLOR_NAMES, COLORS, numberOptions, pickOneType, publicOptions, toOptions } from "./kit.js";

const ORDINALS = ["1ST", "2ND", "3RD", "4TH", "5TH", "6TH"];

/**
 * params.steps: number of words (max 4, all different)
 * params.ask: "index" (what was the Nth word) | "after" (which word came right after X)
 * params.stepMs: how long each word stays up
 */
export const recall = pickOneType("recall", ({ level, rng, timeLimitMs }) => {
  const { steps = 4, ask = "index", stepMs: wanted = 900 } = level.params;
  const words = shuffle(rng, COLORS).slice(0, Math.min(steps, COLORS.length));
  // Each word is painted in a different colour from itself, to distract.
  const inks = words.map((w) => pick(rng, COLORS.filter((c) => c !== w)));
  const startAt = 500;
  const stepMs = Math.max(500, Math.min(wanted, Math.floor((latestOpen(timeLimitMs) - startAt - 600) / words.length)));
  const stages = words.map((w, i) => ({
    at: startAt + i * stepMs,
    until: startAt + (i + 1) * stepMs - 120,
    token: { t: "word", text: COLOR_NAMES[w], ink: inks[i] }
  }));
  const askAt = startAt + words.length * stepMs + 250;
  let prompt;
  let answer;
  if (ask === "after") {
    const i = randInt(rng, 0, words.length - 2);
    prompt = `WHICH WORD CAME RIGHT AFTER ${COLOR_NAMES[words[i]]}?`;
    answer = words[i + 1];
  } else {
    const i = randInt(rng, 0, words.length - 1);
    prompt = `WHAT WAS THE ${ORDINALS[i]} WORD? (THE WORD, NOT ITS INK)`;
    answer = words[i];
  }
  const options = toOptions(rng, COLORS, (c) => ({ label: COLOR_NAMES[c] }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      watch: "READ EVERY WORD. IGNORE THE INK.",
      prompt,
      optionStyle: "buttons",
      stages,
      askAt,
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === answer).id,
    solution: `${COLOR_NAMES[answer]} — ORDER: ${words.map((w) => COLOR_NAMES[w]).join(" → ")}`,
    right: "PERFECT RECALL.",
    wrong: "YOUR MEMORY SLIPPED."
  };
});

// ---------- vault: cross-round memory ----------

/** A 4-digit code with distinct digits (so every decoy is clearly different). */
export function makeVaultCode(rng) {
  return shuffle(rng, ["1", "2", "3", "4", "5", "6", "7", "8", "9"]).slice(0, 4).join("");
}

function vaultDecoys(rng, code) {
  const d = code.split("");
  const out = new Set([code]);
  const swap = (i) => { const c = [...d]; [c[i], c[i + 1]] = [c[i + 1], c[i]]; return c.join(""); };
  const order = shuffle(rng, [0, 1, 2]);
  out.add(swap(order[0]));
  out.add(swap(order[1]));
  // Change one digit to one not already in the code.
  const unused = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].filter((x) => !d.includes(x));
  let guard = 0;
  while (out.size < 4 && guard++ < 50) {
    const c = [...d];
    c[randInt(rng, 0, 3)] = pick(rng, unused);
    out.add(c.join(""));
  }
  return shuffle(rng, [...out]);
}

/**
 * Asks for the code planted earlier in the match (match memory `vault`). When no code was
 * planted (practising this level alone) the code is shown at the start of the round instead,
 * so the round is still fair.
 */
export const vault = pickOneType("vault", ({ level, rng, memory = {} }) => {
  const planted = typeof memory.vault === "string" && /^\d{4}$/.test(memory.vault);
  const code = planted ? memory.vault : makeVaultCode(rng);
  const showMs = level.params.showMs || 1800;
  const askAt = planted ? 0 : 400 + showMs + 300;
  const options = toOptions(rng, vaultDecoys(rng, code), (c) => ({ label: c.split("").join(" ") }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      watch: planted ? null : "NO VAULT CODE WAS PLANTED THIS RUN — MEMORISE THIS ONE.",
      prompt: planted ? "WHAT WAS THE VAULT CODE YOU SAW EARLIER?" : "WHAT WAS THE VAULT CODE?",
      optionStyle: "buttons",
      stages: planted ? [] : [{ at: 400, until: 400 + showMs, token: { t: "text", text: `VAULT CODE: ${code.split("").join(" ")}`, tone: "vault" } }],
      askAt,
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === code).id,
    solution: `VAULT CODE ${code}`,
    right: "VAULT OPENED.",
    wrong: "WRONG CODE. THE VAULT STAYS SHUT."
  };
});

// ---------- symbolmap ----------

const SYMBOLS = ["▲", "●", "■", "◆", "★"];

/**
 * params.symbols: how many symbols in the key (2-4)
 * params.terms: how many symbols in the expression (2-4); only + and − (no precedence)
 * params.showMs: how long the key stays visible
 */
export const symbolmap = pickOneType("symbolmap", ({ level, rng, timeLimitMs }) => {
  const { symbols: symCount = 3, terms: termCount = 3, showMs: wanted = 2600 } = level.params;
  const { syms, values, expr, ops, answer } = attempt(() => {
    const syms = shuffle(rng, SYMBOLS).slice(0, symCount);
    const values = shuffle(rng, [1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, symCount);
    const expr = Array.from({ length: termCount }, (_, i) => (i < symCount ? i : randInt(rng, 0, symCount - 1)));
    const order = shuffle(rng, expr);
    const ops = order.slice(1).map(() => (rng() < 0.6 ? "+" : "−"));
    let total = values[order[0]];
    ops.forEach((op, i) => { total += op === "+" ? values[order[i + 1]] : -values[order[i + 1]]; });
    return total >= 0 && total <= 30 ? { syms, values, expr: order, ops, answer: total } : null;
  });
  const showMs = Math.min(wanted, latestOpen(timeLimitMs) - 900);
  const askAt = 400 + showMs + 200;
  const keyToken = { t: "row", items: syms.map((s, i) => ({ t: "text", text: `${s} = ${values[i]}`, tone: "key" })) };
  const exprText = expr.map((idx, i) => (i === 0 ? syms[idx] : `${ops[i - 1]} ${syms[idx]}`)).join(" ");
  // Decoys: flipping one operator, and near misses.
  const flips = ops.map((_, k) => {
    let t = values[expr[0]];
    ops.forEach((op, i) => { const plus = i === k ? op !== "+" : op === "+"; t += plus ? values[expr[i + 1]] : -values[expr[i + 1]]; });
    return t;
  });
  const options = toOptions(rng, numberOptions(rng, answer, { spread: 3, min: 0, extra: flips }), (n) => ({ label: String(n) }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      watch: "MEMORISE THE KEY.",
      prompt: `${exprText} = ?`,
      optionStyle: "buttons",
      stages: [{ at: 400, until: askAt - 200, token: keyToken }, { at: askAt, until: null, token: { t: "text", text: `${exprText} = ?`, tone: "expr" } }],
      askAt,
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === answer).id,
    solution: `${answer} (${syms.map((s, i) => `${s}=${values[i]}`).join(", ")})`,
    right: "MENTAL MATH MASTERED.",
    wrong: "THE KEY SAYS OTHERWISE."
  };
});
