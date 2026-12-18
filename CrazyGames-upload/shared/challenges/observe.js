// Observation challenges: spot the odd one out, and count matching shapes.
import { pick, randInt, shuffle } from "../rng.js";
import { textBlock } from "./common.js";
import { COLOR_NAMES, COLORS, numberOptions, pickOneType, publicOptions, SHAPE_PLURAL, SHAPES, shape, toOptions } from "./kit.js";

// Look-alike character pairs that stay distinguishable in the game's fonts.
const LOOKALIKES = [["O", "0"], ["b", "d"], ["p", "q"], ["6", "9"], ["E", "F"], ["M", "N"], ["S", "5"], ["Z", "2"], ["8", "B"], ["C", "G"], ["u", "v"], ["W", "VV"]];

/**
 * params.set: "shapes" (one shape differs) | "lookalike" (one character differs)
 * params.count: number of tiles
 */
export const oddone = pickOneType("oddone", ({ level, rng }) => {
  const { set = "shapes", count = 6 } = level.params;
  let tiles;
  let solution;
  if (set === "lookalike") {
    const [a, b] = shuffle(rng, pick(rng, LOOKALIKES));
    tiles = Array.from({ length: count }, (_, i) => ({ odd: i === 0, token: { t: "glyph", text: i === 0 ? b : a } }));
    solution = `THE "${b}" AMONG THE "${a}"S`;
  } else {
    const [base, odd] = shuffle(rng, SHAPES).slice(0, 2);
    const color = pick(rng, COLORS);
    tiles = Array.from({ length: count }, (_, i) => ({ odd: i === 0, token: shape(i === 0 ? odd : base, color) }));
    solution = `THE ${odd.toUpperCase()}`;
  }
  const options = toOptions(rng, shuffle(rng, tiles), (tile) => ({ token: tile.token }));
  return {
    spec: { ui: "question", text: textBlock(level), prompt: "TAP THE ONE THAT'S DIFFERENT.", optionStyle: "tiles", stages: [], options: publicOptions(options) },
    answerId: options.find((o) => o.value.odd).id,
    solution,
    right: "SHARP EYES.",
    wrong: "THAT ONE WAS THE SAME AS THE REST."
  };
});

/**
 * params.target: "shape" | "shapeColor"
 * params.items: [min, max] total items on screen
 * params.showMs: hide the picture after this long, then ask (null = always visible)
 */
export const count = pickOneType("count", ({ level, rng }) => {
  const { target = "shape", items = [8, 10], showMs = null } = level.params;
  const total = randInt(rng, items[0], items[1]);
  const answer = randInt(rng, 2, Math.min(6, total - 3));
  const s = pick(rng, SHAPES);
  const c = pick(rng, COLORS);
  const matches = (it) => it.shape === s && (target !== "shapeColor" || it.color === c);
  const list = Array.from({ length: answer }, () => ({ shape: s, color: target === "shapeColor" ? c : pick(rng, COLORS) }));
  while (list.length < total) {
    // Decoys: same shape in another colour, or same colour in another shape.
    const it = target === "shapeColor" && rng() < 0.6
      ? (rng() < 0.5 ? { shape: s, color: pick(rng, COLORS.filter((x) => x !== c)) } : { shape: pick(rng, SHAPES.filter((x) => x !== s)), color: c })
      : { shape: pick(rng, SHAPES), color: pick(rng, COLORS) };
    if (!matches(it)) list.push(it);
  }
  const grid = { t: "grid", cols: Math.ceil(Math.sqrt(total)), items: shuffle(rng, list).map((it) => shape(it.shape, it.color)) };
  const what = target === "shapeColor" ? `${COLOR_NAMES[c]} ${SHAPE_PLURAL[s]}` : SHAPE_PLURAL[s];
  const askAt = showMs ? 400 + showMs : 0;
  const options = toOptions(rng, numberOptions(rng, answer, { spread: 2, min: 0 }), (n) => ({ label: String(n) }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      watch: showMs ? `MEMORISE THE PICTURE — COUNT THE ${what}.` : null,
      prompt: `HOW MANY ${what}${showMs ? " WERE THERE" : ""}?`,
      optionStyle: "buttons",
      stages: [{ at: showMs ? 400 : 0, until: showMs ? askAt : null, token: grid }],
      askAt,
      options: publicOptions(options)
    },
    answerId: options.find((o) => o.value === answer).id,
    solution: `${answer} ${what}`,
    right: "COUNTED PERFECTLY.",
    wrong: "MISCOUNTED."
  };
});
