// Client renderer registry, keyed by the `ui` field of a challenge spec. A new challenge
// type can reuse an existing renderer or register its own here.
import alerts from "./alerts.js";
import choice from "./choice.js";
import question from "./question.js";
import sequence from "./sequence.js";
import signal from "./signal.js";
import attentionSwitch from "./switch.js";

const RENDERERS = new Map([choice, signal, alerts, sequence, question, attentionSwitch].map((r) => [r.ui, r]));

export function getRenderer(ui) {
  const r = RENDERERS.get(ui);
  if (!r) throw new Error(`No renderer for "${ui}"`);
  return r;
}

export function registerRenderer(renderer) {
  RENDERERS.set(renderer.ui, renderer);
}
