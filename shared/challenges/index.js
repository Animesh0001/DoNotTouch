// Challenge registry. To add a new challenge type: write a module with the contract in
// ./common.js, register it here, and add a matching renderer in js/challenges/ (keyed by
// the `ui` value its spec uses). Existing renderers can be reused: most new types use the
// generic "question" renderer with display tokens (see ./kit.js).
import alerts from "./alerts.js";
import choice from "./choice.js";
import { combine, conditional, logic } from "./logic.js";
import { recall, symbolmap, vault } from "./memory.js";
import { count, oddone } from "./observe.js";
import opposite from "./opposite.js";
import { numseq, pattern } from "./patterns.js";
import sequence from "./sequence.js";
import signal from "./signal.js";
import { stroop } from "./stroop.js";
import attentionSwitch from "./switch.js";

const REGISTRY = new Map(
  [choice, signal, opposite, alerts, sequence, oddone, count, logic, conditional, combine, pattern, numseq, recall, vault, symbolmap, stroop, attentionSwitch]
    .map((c) => [c.type, c])
);

export function getChallenge(type) {
  const challenge = REGISTRY.get(type);
  if (!challenge) throw new Error(`Unknown challenge type: ${type}`);
  return challenge;
}

export function registerChallenge(challenge) {
  REGISTRY.set(challenge.type, challenge);
}

export function challengeTypes() {
  return [...REGISTRY.keys()];
}
