// Level 11 — Memory Trap, and Level 15 — Final Chaos.
// A sequence of colours flashes on four pads, then hides; the player repeats it.
// Final Chaos adds a forwards/backwards rule with tricky wording, a GO gate with decoys
// (pressing before the green GO is a mistake) and visual distractions.
import { pick, randInt } from "../rng.js";
import { COLOR_IDS, COLOR_NAMES, clientElapsedOr, EARLY_TOLERANCE_MS, invalid, MIN_ANSWER_WINDOW_MS, textBlock, verdict } from "./common.js";

const FORWARD_RULES = [
  ["ENTER IT", "IN ORDER."],
  ["DON'T REVERSE IT.", "FIRST TO LAST."],
  ["NOT BACKWARDS.", "SAME ORDER."]
];
const BACKWARD_RULES = [
  ["ENTER IT", "BACKWARDS."],
  ["REVERSE IT.", "LAST TO FIRST."],
  ["DON'T GO FORWARDS.", "LAST COLOUR FIRST."]
];
const FAKE_SHOUTS = ["PRESS NOW!", "TOO SLOW!", "GO GO GO!", "HURRY!"];

function makeSequence(rng, length) {
  const seq = [];
  while (seq.length < length) {
    const c = pick(rng, COLOR_IDS);
    if (c !== seq[seq.length - 1]) seq.push(c); // no back-to-back repeats: every flash is distinct
  }
  return seq;
}

export default {
  type: "sequence",

  generate({ level, rng, difficulty = 0, timeLimitMs }) {
    const p = level.params;
    const length = p.length + Math.min(2, Math.floor(difficulty / (p.gate ? 2 : 1)));
    const sequence = makeSequence(rng, length);
    const showAt = 700;
    // Leave room to enter the sequence: ~550 ms per press plus the minimum window.
    const inputNeed = MIN_ANSWER_WINDOW_MS + length * 550;
    const gateMax = p.gate ? 2000 : 0;
    const maxStep = Math.floor((timeLimitMs - inputNeed - gateMax - showAt - 250) / length);
    const stepMs = Math.max(380, Math.min(p.stepMs, maxStep));
    const hideAt = showAt + length * stepMs + 250;
    let direction = p.direction === "backward" ? "backward" : "forward";
    let rule = direction === "backward" ? { title: "REPEAT IT", highlight: "BACKWARDS." } : { title: "REPEAT IT", highlight: "IN ORDER." };
    let gate = null;
    const distractions = [];

    if (p.gate) {
      direction = rng() < 0.5 ? "forward" : "backward";
      const [title, highlight] = pick(rng, direction === "forward" ? FORWARD_RULES : BACKWARD_RULES);
      rule = { title, highlight };
      const signalAt = hideAt + randInt(rng, 1100, gateMax);
      const decoys = [];
      const decoyCount = randInt(rng, 1, 2);
      for (let i = 0; i < decoyCount; i += 1) {
        decoys.push({ at: randInt(rng, hideAt + 400, signalAt - 500), ...pick(rng, [{ color: "yellow", label: "GO?" }, { color: "red", label: "GO" }, { color: "blue", label: "NOW" }]) });
      }
      decoys.sort((a, b) => a.at - b.at);
      gate = { signalAt, decoys };
      for (let i = 0; i < 4; i += 1) distractions.push({ at: randInt(rng, showAt, hideAt), kind: pick(rng, ["shake", "flash"]) });
      distractions.push({ at: randInt(rng, hideAt + 200, signalAt - 300), kind: "shout", text: pick(rng, FAKE_SHOUTS) });
      distractions.sort((a, b) => a.at - b.at);
    }

    const inputAt = gate ? gate.signalAt : hideAt;
    const expected = direction === "backward" ? [...sequence].reverse() : sequence;
    return {
      spec: { ui: "sequence", text: textBlock(level), colors: COLOR_IDS, sequence, showAt, stepMs, hideAt, rule, gate, distractions },
      key: { expected, direction, inputAt, gated: Boolean(gate) },
      durationMs: timeLimitMs,
      minWindowMs: inputAt
    };
  },

  validate({ key, spec, submission, elapsedMs, clientElapsedMs }) {
    const seq = submission?.sequence;
    if (!Array.isArray(seq) || seq.length === 0 || seq.length > key.expected.length) return invalid();
    if (!seq.every((c) => spec.colors.includes(c))) return invalid();
    // Early input: the client reports when the first pad was pressed; the server's own
    // clock adds a lower bound on when the submission could honestly arrive.
    const first = clientElapsedOr(submission.firstInputMs, clientElapsedOr(clientElapsedMs, elapsedMs));
    if (first < key.inputAt || elapsedMs < key.inputAt - EARLY_TOLERANCE_MS) {
      return verdict(false, key.gated ? "TOO EARLY. WAIT FOR THE GREEN GO." : "TOO EARLY. WATCH FIRST.");
    }
    if (seq.length !== key.expected.length) return invalid();
    const correct = seq.every((c, i) => c === key.expected[i]);
    if (correct) return verdict(true, key.gated ? "CHAOS CONQUERED." : "PERFECT RECALL.");
    return verdict(false, key.direction === "backward" ? "WRONG ORDER. IT WAS BACKWARDS." : "WRONG SEQUENCE.");
  },

  timeout() {
    return { correct: false, reason: "TIME'S UP. MEMORY WIPED." };
  },

  solution({ key }) {
    return key.expected.map((c) => COLOR_NAMES[c]).join(" → ");
  },

  solve({ key }) {
    return { submission: { sequence: [...key.expected], firstInputMs: key.inputAt + 50 }, atMs: key.inputAt + 400 };
  },

  candidates({ key, spec }) {
    const wrong = [...key.expected];
    wrong[wrong.length - 1] = spec.colors.find((c) => c !== wrong[wrong.length - 1] && c !== wrong[wrong.length - 2]);
    return [
      { submission: { sequence: [...key.expected], firstInputMs: key.inputAt + 50 }, atMs: key.inputAt + 400 },
      { submission: { sequence: wrong, firstInputMs: key.inputAt + 50 }, atMs: key.inputAt + 400 },
      { submission: { sequence: [...key.expected], firstInputMs: Math.max(0, key.inputAt - 300) }, atMs: Math.max(0, key.inputAt - 250) }
    ];
  }
};
