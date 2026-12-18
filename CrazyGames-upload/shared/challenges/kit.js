// Building blocks for "pick one option" challenges and the display tokens the client
// renders (see js/challenges/tokens.js).
//
// Token shapes:
//   { t: "shape", shape, color, n? }   coloured glyph with an optional number
//   { t: "word", text, ink }           big word painted in an ink colour
//   { t: "glyph", text }               a single character (look-alike puzzles)
//   { t: "num", n }                    big number
//   { t: "text", text, tone? }         a line of text
//   { t: "row", items: Token[] }       tokens side by side
//   { t: "grid", items: Token[], cols } tokens in a grid
//   { t: "q" }                         question-mark box
//   { t: "rules", lines: string[], subject: Token }  IF/ELSE rule list with the tile it applies to
import { pick, randInt, randomId, shuffle } from "../rng.js";
import { invalid, isEarly, verdict } from "./common.js";

export const SHAPES = ["circle", "square", "triangle", "diamond", "star"];
export const SHAPE_NAMES = { circle: "CIRCLE", square: "SQUARE", triangle: "TRIANGLE", diamond: "DIAMOND", star: "STAR" };
export const SHAPE_PLURAL = { circle: "CIRCLES", square: "SQUARES", triangle: "TRIANGLES", diamond: "DIAMONDS", star: "STARS" };
export const COLORS = ["red", "blue", "green", "yellow"];
export const COLOR_NAMES = { red: "RED", blue: "BLUE", green: "GREEN", yellow: "YELLOW", purple: "PURPLE" };

export const shape = (s, color, n) => (n === undefined ? { t: "shape", shape: s, color } : { t: "shape", shape: s, color, n });

export function randomItem(rng, { shapes = SHAPES, colors = COLORS, min = 1, max = 9 } = {}) {
  return { shape: pick(rng, shapes), color: pick(rng, colors), n: randInt(rng, min, max) };
}

/** Wraps values into options with unguessable ids. */
export function toOptions(rng, values, render) {
  return values.map((value) => ({ id: randomId(rng, 6), ...render(value), value }));
}

/** Strips server-only fields from options before they go into the public spec. */
export function publicOptions(options) {
  return options.map(({ value: _value, ...rest }) => rest);
}

/** Distinct numeric distractors around an answer. */
export function numberOptions(rng, answer, { spread = 3, count = 4, min = 0, extra = [] } = {}) {
  const set = new Set([answer]);
  for (const e of extra) if (Number.isInteger(e) && e >= min && set.size < count) set.add(e);
  let guard = 0;
  while (set.size < count && guard++ < 200) {
    const d = randInt(rng, 1, spread) * (rng() < 0.5 ? -1 : 1);
    if (answer + d >= min) set.add(answer + d);
  }
  return shuffle(rng, [...set]);
}

/**
 * Factory for challenge types whose answer is exactly one option ({ choice: id }).
 * `build(ctx)` returns { spec, answerId, solution, right?, wrong? }; spec.options must be
 * public (no answer marker). Validation, solving and candidate enumeration are shared.
 */
export function pickOneType(type, build) {
  return {
    type,
    generate(ctx) {
      const timeLimitMs = ctx.timeLimitMs;
      const built = build(ctx);
      return {
        spec: built.spec,
        key: { answer: built.answerId, solution: built.solution, right: built.right, wrong: built.wrong, askAt: built.spec.askAt || 0 },
        durationMs: timeLimitMs,
        minWindowMs: built.spec.askAt || 0,
        remember: built.remember
      };
    },
    validate({ key, spec, submission, elapsedMs, clientElapsedMs }) {
      const id = submission?.choice;
      if (typeof id !== "string" || !spec.options.some((o) => o.id === id)) return invalid();
      if (key.askAt && isEarly({ signalAt: key.askAt, elapsedMs, clientElapsedMs })) return verdict(false, "TOO EARLY. WAIT FOR THE QUESTION.");
      return id === key.answer ? verdict(true, key.right || "CORRECT.") : verdict(false, key.wrong || "WRONG ANSWER.");
    },
    timeout() {
      return { correct: false, reason: "TIME'S UP." };
    },
    solution({ key }) {
      return key.solution;
    },
    solve({ key }) {
      return { submission: { choice: key.answer }, atMs: key.askAt || 0 };
    },
    candidates({ key, spec }) {
      return spec.options.map((o) => ({ submission: { choice: o.id }, atMs: key.askAt || 0 }));
    }
  };
}

/** Retries a generator until it returns a value (used for "exactly one match" puzzles). */
export function attempt(fn, tries = 400) {
  for (let i = 0; i < tries; i += 1) {
    const out = fn(i);
    if (out) return out;
  }
  throw new Error("generator could not satisfy its constraints");
}

export function describeItem(item) {
  return `${COLOR_NAMES[item.color]} ${SHAPE_NAMES[item.shape]}${item.n !== undefined ? ` ${item.n}` : ""}`;
}
