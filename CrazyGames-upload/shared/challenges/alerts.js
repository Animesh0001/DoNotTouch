// Level 14 — Fake Alert. Warning tiles pop up across a 3x3 grid at random times and places.
// Exactly one is genuine: a RED tile reading "ALERT". Every other combination is fake.
import { pick, randInt, randomId, shuffle } from "../rng.js";
import { invalid, isEarly, latestOpen, textBlock, verdict } from "./common.js";

const GRID = 3;
const FAKES = [
  { color: "yellow", label: "ALERT" },
  { color: "blue", label: "ALERT" },
  { color: "green", label: "ALERT" },
  { color: "red", label: "DRILL" },
  { color: "red", label: "FAKE" },
  { color: "red", label: "TEST" }
];
const GENUINE = { color: "red", label: "ALERT" };

export default {
  type: "alerts",

  generate({ level, rng, difficulty = 0, timeLimitMs }) {
    const cells = GRID * GRID;
    const latest = latestOpen(timeLimitMs) - 500;
    const genuineAt = randInt(rng, Math.min(2200, latest), Math.min(latest, 4600 + Math.min(1200, difficulty * 300)));
    const genuineCell = randInt(rng, 0, cells - 1);
    const signals = [];
    const fakeCount = randInt(rng, 4, 6) + Math.min(3, difficulty);
    for (let i = 0; i < fakeCount; i += 1) {
      const at = randInt(rng, 350, genuineAt + 1600);
      const dur = randInt(rng, 650, 1100);
      // Never cover the genuine tile's cell once it is showing.
      const free = shuffle(rng, [...Array(cells).keys()]).filter((c) => {
        if (c === genuineCell && at + dur >= genuineAt) return false;
        return !signals.some((s) => s.cell === c && at < s.until && s.at < at + dur);
      });
      if (!free.length) continue;
      signals.push({ id: randomId(rng, 6), cell: free[0], at, until: at + dur, ...pick(rng, FAKES) });
    }
    const genuineId = randomId(rng, 6);
    signals.push({ id: genuineId, cell: genuineCell, at: genuineAt, until: null, ...GENUINE });
    // Sort by time so the list order reveals nothing beyond the schedule itself.
    signals.sort((a, b) => a.at - b.at);
    return {
      spec: { ui: "alerts", text: textBlock(level), grid: GRID, signals },
      key: { genuineId, genuineAt, fakeIds: signals.filter((s) => s.id !== genuineId).map((s) => s.id) },
      durationMs: timeLimitMs,
      minWindowMs: genuineAt
    };
  },

  validate({ key, submission, elapsedMs, clientElapsedMs }) {
    const id = submission?.signal;
    if (typeof id !== "string") return invalid();
    if (id === key.genuineId) {
      if (isEarly({ signalAt: key.genuineAt, elapsedMs, clientElapsedMs })) return verdict(false, "THAT WASN'T ON SCREEN YET.");
      return verdict(true, "GENUINE ALERT. GOOD EYES.");
    }
    if (key.fakeIds.includes(id)) return verdict(false, "THAT ALERT WAS FAKE.");
    return invalid();
  },

  timeout() {
    return { correct: false, reason: "TIME'S UP. THE REAL ALERT WENT UNANSWERED." };
  },

  solution() {
    return "ONLY THE RED TILE READING ALERT";
  },

  solve({ key }) {
    return { submission: { signal: key.genuineId }, atMs: key.genuineAt + 150 };
  },

  candidates({ key, spec }) {
    return spec.signals.map((s) => ({ submission: { signal: s.id }, atMs: s.id === key.genuineId ? key.genuineAt + 150 : s.at + 20 }));
  }
};
