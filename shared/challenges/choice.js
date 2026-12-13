// "Pick a button" challenges: the forbidden button, colour confusion, reflex checks,
// the mind trick and the restraint test (where the only winning move is not to press).
import { pick, shuffle } from "../rng.js";
import { invalid, textBlock, verdict } from "./common.js";

function message(messages, correct, id) {
  const entry = correct ? messages.correct : messages.wrong;
  return (typeof entry === "object" ? entry[id] || entry.default : entry) || (correct ? "CORRECT." : "WRONG.");
}

export default {
  type: "choice",

  generate({ level, rng }) {
    const p = level.params;
    let buttons = p.buttons.map((b) => ({ ...b }));
    // Mind trick: give one button the name of a different colour.
    if (p.mismatch) {
      const target = buttons.find((b) => b.id === p.mismatch);
      target.label = pick(rng, buttons.filter((b) => b.id !== p.mismatch).map((b) => b.label));
    }
    if (p.shuffle) buttons = shuffle(rng, buttons);
    return {
      spec: { ui: "choice", text: textBlock(level), buttons },
      key: { correct: [...p.correct], messages: p.messages, timeoutCorrect: Boolean(p.timeoutCorrect), solution: p.solution },
      durationMs: level.seconds * 1000,
      minWindowMs: 0
    };
  },

  validate({ key, spec, submission }) {
    const id = submission?.choice;
    if (typeof id !== "string" || !spec.buttons.some((b) => b.id === id)) return invalid();
    const correct = key.correct.includes(id);
    return verdict(correct, message(key.messages, correct, id));
  },

  timeout({ key }) {
    if (key.timeoutCorrect) return { correct: true, reason: key.messages.timeout || "NERVES OF STEEL." };
    return { correct: false, reason: key.messages.timeout || "TIME'S UP. TOO SLOW." };
  },

  solution({ key }) {
    return key.solution;
  }
};
