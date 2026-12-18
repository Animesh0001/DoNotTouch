// "Wait for the signal" challenges: patience tests, the decoy and Lightning Reflex.
// A single button changes appearance at scheduled times; pressing it before the real
// signal is a mistake.
import { randInt } from "../rng.js";
import { reactionBonus } from "../scoring.js";
import { invalid, isEarly, latestOpen, reactionTime, textBlock, verdict } from "./common.js";

export default {
  type: "signal",

  generate({ level, rng, difficulty = 0, timeLimitMs }) {
    const p = level.params;
    const latest = latestOpen(timeLimitMs);
    let signalAt = p.signalAt;
    const phases = [];
    if (p.signalRange) {
      // Random timing; harder rounds can start later and add a fake-out flicker first.
      const [min, max] = p.signalRange;
      signalAt = randInt(rng, min, Math.min(latest, max + Math.min(1000, difficulty * 250)));
      if (p.fakeOut) {
        const fakeAt = randInt(rng, 600, Math.max(700, signalAt - 700));
        phases.push({ at: fakeAt, ...p.fakeOut });
      }
    }
    signalAt = Math.min(signalAt, latest);
    for (const phase of p.phases || []) phases.push({ ...phase, at: phase.at ?? signalAt });
    phases.push({ at: signalAt, ...p.signal });
    phases.sort((a, b) => a.at - b.at);
    return {
      spec: { ui: "signal", text: textBlock(level), initial: { ...p.initial }, phases },
      key: { signalAt, messages: p.messages, reactionScoring: Boolean(p.reactionScoring) },
      durationMs: timeLimitMs,
      minWindowMs: signalAt
    };
  },

  validate({ key, submission, elapsedMs, clientElapsedMs, latencyMs }) {
    if (!submission || submission.press !== true) return invalid();
    if (isEarly({ signalAt: key.signalAt, elapsedMs, clientElapsedMs })) return verdict(false, key.messages.early);
    if (!key.reactionScoring) return verdict(true, key.messages.correct);
    const reaction = reactionTime({ signalAt: key.signalAt, elapsedMs, clientElapsedMs, latencyMs });
    return { ...verdict(true, `${key.messages.correct} ${Math.round(reaction)} MS.`, reactionBonus(reaction)), reactionMs: Math.round(reaction) };
  },

  timeout({ key }) {
    return { correct: false, reason: key.messages.timeout || "TIME'S UP. TOO SLOW." };
  },

  solution({ key }) {
    return `PRESS AFTER THE SIGNAL (${(key.signalAt / 1000).toFixed(1)}S)`;
  },

  solve({ key }) {
    return { submission: { press: true }, atMs: key.signalAt + 150 };
  },

  candidates({ key }) {
    return [
      { submission: { press: true }, atMs: Math.max(0, key.signalAt - 400) },
      { submission: { press: true }, atMs: key.signalAt + 150 }
    ];
  }
};
