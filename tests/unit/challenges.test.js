import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getChallenge } from "../../shared/challenges/index.js";
import { buildRound, LEVEL_COUNT, LEVELS } from "../../shared/levels.js";
import { seededRng } from "../../shared/rng.js";

// Produces a correct answer and the time to send it, from the generated key.
function solve(round) {
  const { key, spec, challenge } = round;
  switch (challenge.type) {
    case "choice":
      return key.correct.length ? { answer: { choice: key.correct[0] }, at: 100 } : null;
    case "opposite":
      return { answer: { choice: key.answer }, at: 100 };
    case "signal":
      return { answer: { press: true }, at: key.signalAt + 200 };
    case "alerts":
      return { answer: { signal: key.genuineId }, at: key.genuineAt + 200 };
    case "sequence":
      return { answer: { sequence: key.expected, firstInputMs: key.inputAt + 50 }, at: key.inputAt + 900 };
    default:
      throw new Error(spec.ui);
  }
}

function check(round, answer, at, clientAt = at) {
  return round.challenge.validate({ key: round.key, spec: round.spec, submission: answer, elapsedMs: at, clientElapsedMs: clientAt, latencyMs: 50 });
}

describe("level catalogue", () => {
  it("has 15 levels numbered 1..15 with the requested difficulty tiers", () => {
    assert.equal(LEVEL_COUNT, 15);
    LEVELS.forEach((l, i) => assert.equal(l.number, i + 1));
    const tiers = LEVELS.map((l) => l.tier);
    assert.deepEqual(tiers.slice(0, 5), Array(5).fill("easy"));
    assert.deepEqual(tiers.slice(5, 10), Array(5).fill("medium"));
    assert.deepEqual(tiers.slice(10, 14), Array(4).fill("hard"));
    assert.equal(tiers[14], "extreme");
  });

  it("preserves the original 10 round instructions", () => {
    const original = ["PRESS RED.", "BLUE.", "GREEN.", "YELLOW.", "GREEN NOW.", "WRONG COLOR.", "WAIT…", "ANYTHING BUT RED.", "BLUE NOW.", "PRESS ANYTHING."];
    assert.deepEqual(LEVELS.slice(0, 10).map((l) => l.text.highlight), original);
  });
});

describe("every level is solvable and rejects wrong answers", () => {
  for (const level of LEVELS) {
    it(`level ${level.number} (${level.text.type})`, () => {
      for (let seed = 1; seed <= 40; seed += 1) {
        const round = buildRound(level, { rng: seededRng(seed * 7919 + level.number), difficulty: seed % 4 });
        assert.ok(round.durationMs > round.minWindowMs, "answer window must be open");
        const sol = solve(round);
        if (!sol) {
          // Restraint test: doing nothing is correct, pressing anything is wrong.
          assert.equal(round.challenge.timeout({ key: round.key, spec: round.spec }).correct, true);
          for (const b of round.spec.buttons) assert.equal(check(round, { choice: b.id }, 500).correct, false);
          continue;
        }
        assert.ok(sol.at < round.durationMs, "a correct answer fits inside the window");
        const v = check(round, sol.answer, sol.at);
        assert.equal(v.valid, true);
        assert.equal(v.correct, true, `seed ${seed}: ${v.reason}`);
        assert.equal(round.challenge.timeout({ key: round.key, spec: round.spec }).correct, false);
        assert.equal(typeof round.challenge.solution({ key: round.key, spec: round.spec }), "string");
      }
    });
  }
});

describe("challenge validation details", () => {
  const rng = seededRng(42);

  it("rejects malformed submissions as invalid instead of scoring them", () => {
    for (const level of LEVELS) {
      const round = buildRound(level, { rng });
      for (const bad of [null, {}, { choice: 5 }, { choice: "purple" }, { signal: 1 }, { sequence: "red" }, { sequence: Array(20).fill("red") }]) {
        const v = check(round, bad, 99999);
        if (v.valid) assert.equal(v.correct, false, `level ${level.number} accepted ${JSON.stringify(bad)}`);
      }
    }
  });

  it("forbidden button: red is wrong, everything else right", () => {
    const round = buildRound(LEVELS[0], { rng });
    assert.equal(check(round, { choice: "red" }, 100).correct, false);
    for (const id of ["blue", "green", "yellow"]) assert.equal(check(round, { choice: id }, 100).correct, true);
  });

  it("mind trick: exactly one button's word mismatches its colour, and it is the answer", () => {
    for (let s = 0; s < 30; s += 1) {
      const round = buildRound(LEVELS[5], { rng: seededRng(s + 1) });
      const mismatched = round.spec.buttons.filter((b) => b.label.toLowerCase() !== b.color);
      assert.equal(mismatched.length, 1);
      assert.equal(check(round, { choice: mismatched[0].id }, 100).correct, true);
    }
  });

  it("signal rounds: early presses are mistakes, judged by client report and server clock", () => {
    const round = buildRound(LEVELS[2], { rng });
    assert.equal(check(round, { press: true }, 1000).correct, false); // early on both clocks
    assert.equal(check(round, { press: true }, 2500, 2100).correct, false); // client saw it early
    assert.equal(check(round, { press: true }, 2000, 2600).correct, false); // client lies; server says early
    assert.equal(check(round, { press: true }, 2500, 2400).correct, true);
  });

  it("lightning reflex awards a bigger bonus for faster reactions, with bounded latency credit", () => {
    const round = buildRound(LEVELS[12], { rng });
    const at = round.key.signalAt;
    const fast = check(round, { press: true }, at + 180, at + 160);
    const slow = check(round, { press: true }, at + 520, at + 500);
    assert.ok(fast.correct && slow.correct);
    assert.ok(fast.bonus > slow.bonus);
    // A client claiming a 0 ms reaction cannot get more than the latency credit off the server's measure.
    const liar = check(round, { press: true }, at + 900, at + 1);
    assert.ok(liar.reactionMs >= 900 - 300);
  });

  it("reverse psychology always has exactly one correct button", () => {
    for (let s = 0; s < 200; s += 1) {
      const round = buildRound(LEVELS[11], { rng: seededRng(s + 1), difficulty: s % 3 });
      assert.equal(round.spec.buttons.length, 2);
      const results = round.spec.buttons.map((b) => check(round, { choice: b.id }, 100).correct);
      assert.equal(results.filter(Boolean).length, 1, `${round.spec.text.title} ${round.spec.text.highlight}`);
      assert.notEqual(round.key.answer, round.key.literal);
    }
  });

  it("fake alert: fakes are mistakes, the genuine alert only counts once it is visible", () => {
    const round = buildRound(LEVELS[13], { rng: seededRng(9) });
    const { genuineId, genuineAt, fakeIds } = round.key;
    assert.ok(fakeIds.length >= 4);
    const genuine = round.spec.signals.filter((s) => s.color === "red" && s.label === "ALERT");
    assert.equal(genuine.length, 1, "exactly one tile looks genuine");
    assert.equal(check(round, { signal: fakeIds[0] }, genuineAt + 100).correct, false);
    assert.equal(check(round, { signal: genuineId }, genuineAt - 500).correct, false);
    assert.equal(check(round, { signal: genuineId }, genuineAt + 300).correct, true);
    assert.equal(check(round, { signal: "nope" }, genuineAt + 300).valid, false);
  });

  it("memory trap: sequence length grows with difficulty, order matters", () => {
    const easy = buildRound(LEVELS[10], { rng: seededRng(1), difficulty: 0 });
    const hard = buildRound(LEVELS[10], { rng: seededRng(1), difficulty: 2 });
    assert.equal(easy.spec.sequence.length, 4);
    assert.equal(hard.spec.sequence.length, 6);
    const wrong = [...easy.key.expected].reverse();
    if (wrong.join() !== easy.key.expected.join()) assert.equal(check(easy, { sequence: wrong, firstInputMs: easy.key.inputAt + 10 }, easy.key.inputAt + 900).correct, false);
    assert.equal(check(easy, { sequence: easy.key.expected, firstInputMs: 100 }, easy.key.inputAt + 900).correct, false, "input during display is early");
  });

  it("final chaos: backwards rule, GO gate and distractions", () => {
    let sawBackward = false;
    for (let s = 1; s <= 30; s += 1) {
      const round = buildRound(LEVELS[14], { rng: seededRng(s) });
      const { spec, key } = round;
      assert.ok(spec.gate && spec.gate.signalAt > spec.hideAt);
      assert.ok(spec.distractions.length >= 4);
      for (const d of spec.gate.decoys) assert.ok(d.at < spec.gate.signalAt && d.color !== "green");
      if (key.direction === "backward") {
        sawBackward = true;
        assert.deepEqual(key.expected, [...spec.sequence].reverse());
        const forwards = check(round, { sequence: spec.sequence, firstInputMs: key.inputAt + 10 }, key.inputAt + 900);
        if (spec.sequence.join() !== key.expected.join()) assert.equal(forwards.correct, false);
      }
      // A single press before GO is an immediate mistake.
      assert.equal(check(round, { sequence: [spec.colors[0]], firstInputMs: spec.gate.signalAt - 300 }, spec.gate.signalAt - 250).correct, false);
    }
    assert.ok(sawBackward);
  });

  it("registry exposes every type used by a level", () => {
    for (const level of LEVELS) assert.ok(getChallenge(level.type));
    assert.throws(() => getChallenge("nope"));
  });
});
