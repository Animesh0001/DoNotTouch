// Stroop: a colour word painted in a different ink. Answer the ink (or, when asked, the word).
// params.target: "ink" | "word"
// params.deranged: paint every answer button in a colour other than its own label.
import { pick, shuffle } from "../rng.js";
import { textBlock } from "./common.js";
import { COLOR_NAMES, COLORS, pickOneType, publicOptions, toOptions } from "./kit.js";

function derangement(rng, list) {
  for (;;) {
    const out = shuffle(rng, list);
    if (out.every((v, i) => v !== list[i])) return out;
  }
}

export const stroop = pickOneType("stroop", ({ level, rng }) => {
  const { target = "ink", deranged = false } = level.params;
  const word = pick(rng, COLORS);
  const ink = pick(rng, COLORS.filter((c) => c !== word));
  const answer = target === "word" ? word : ink;
  const paints = deranged ? derangement(rng, COLORS) : COLORS;
  const options = toOptions(rng, COLORS.map((c, i) => ({ c, paint: paints[i] })), (o) => ({ label: COLOR_NAMES[o.c], color: o.paint }));
  return {
    spec: {
      ui: "question",
      text: textBlock(level),
      prompt: target === "word" ? "TAP WHAT THE WORD SAYS — IGNORE ITS INK." : "TAP THE INK COLOUR — IGNORE WHAT THE WORD SAYS.",
      optionStyle: "buttons",
      stages: [{ at: 0, until: null, token: { t: "word", text: COLOR_NAMES[word], ink } }],
      options: publicOptions(shuffle(rng, options))
    },
    answerId: options.find((o) => o.value.c === answer).id,
    solution: target === "word" ? `THE WORD SAID ${COLOR_NAMES[word]}` : `THE INK WAS ${COLOR_NAMES[ink]}`,
    right: "YOUR BRAIN WON THE FIGHT.",
    wrong: target === "word" ? "YOU READ THE INK." : "YOU READ THE WORD."
  };
});
