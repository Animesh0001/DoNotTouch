// Challenge registry. To add a new challenge type: write a module with the contract in
// ./common.js, register it here, and add a matching renderer in js/challenges/ (keyed by
// the `ui` value its spec uses). Existing renderers can be reused.
import alerts from "./alerts.js";
import choice from "./choice.js";
import opposite from "./opposite.js";
import sequence from "./sequence.js";
import signal from "./signal.js";

const REGISTRY = new Map([choice, signal, opposite, alerts, sequence].map((c) => [c.type, c]));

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
