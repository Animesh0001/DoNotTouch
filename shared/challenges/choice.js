// "Pick a button" challenges with fixed buttons: the forbidden button, colour
// confusion, the mind trick, "avoid all but one" and the restraint test (where the only
// winning move is not to press anything).
import { pick, shuffle } from "../rng.js";
import { COLOR_NAMES, invalid, textBlock, verdict } from "./common.js";

const COLORS4 = ["red", "blue", "green", "yellow"];

function message(messages, correct, id) {
  const entry = correct ? messages.correct : messages.wrong;
  return (typeof entry === "object" ? entry[id] || entry.default : entry) || (correct ? "CORRECT." : "WRONG.");
}

export default {
  type: "choice",

  generate({ level, rng, timeLimitMs }) {
    const p = level.params;
    let buttons = (p.buttons || COLORS4.map((c) => ({ id: c, color: c, label: COLOR_NAMES[c] }))).map((b) => ({ ...b }));
    let correct = p.correct ? [...p.correct] : [];
    let text = textBlock(level);
    let solution = p.solution;

    // "Avoid every colour but one": exactly one button is safe.
    if (p.avoidAllBut) {
      const safe = pick(rng, COLORS4);
      const avoid = COLORS4.filter((c) => c !== safe).map((c) => COLOR_NAMES[c]);
      correct = [safe];
      text = { ...text, highlight: `${avoid[0]}, ${avoid[1]} & ${avoid[2]}.` };
      solution = COLOR_NAMES[safe];
    }
    // Mind trick: give one button the name of a different colour.
    // "random" picks the mismatched button each round; exactly that button is correct.
    if (p.mismatch) {
      const targetId = p.mismatch === "random" ? pick(rng, buttons).id : p.mismatch;
      const target = buttons.find((b) => b.id === targetId);
      target.label = pick(rng, buttons.filter((b) => b.id !== targetId).map((b) => b.label));
      if (p.mismatch === "random") {
        correct = [targetId];
        solution = `THE ${COLOR_NAMES[targetId] || targetId.toUpperCase()} BUTTON (ITS WORD WAS WRONG)`;
      }
    }
    if (p.shuffle) buttons = shuffle(rng, buttons);
    return {
      spec: { ui: "choice", text, buttons },
      key: { correct, messages: p.messages, timeoutCorrect: Boolean(p.timeoutCorrect), solution },
      durationMs: timeLimitMs,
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
  },

  solve({ key }) {
    return key.correct.length ? { submission: { choice: key.correct[0] }, atMs: 100 } : null;
  },

  candidates({ spec }) {
    return spec.buttons.map((b) => ({ submission: { choice: b.id }, atMs: 100 }));
  }
};
