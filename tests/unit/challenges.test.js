import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getChallenge } from "../../shared/challenges/index.js";
import { MIN_ANSWER_WINDOW_MS } from "../../shared/challenges/common.js";
import { COLOR_NAMES } from "../../shared/challenges/kit.js";
import { sequencePredictions } from "../../shared/challenges/patterns.js";
import { SWITCH_RULES } from "../../shared/challenges/switch.js";
import { DIFFICULTIES, DIFFICULTY_IDS, getDifficulty } from "../../shared/difficulties.js";
import { buildRound, getLevel, getLevels, levelMeta, maxSurvivalRounds, overtimeLevels, verifyRound } from "../../shared/levels.js";
import { seededRng } from "../../shared/rng.js";

const SEEDS = 60;

function check(round, submission, at, clientAt = at) {
  return round.challenge.validate({ key: round.key, spec: round.spec, submission, elapsedMs: at, clientElapsedMs: clientAt, latencyMs: 50 });
}
const ctx = (round) => ({ key: round.key, spec: round.spec });
const findLevel = (difficulty, type, pred = () => true) => getLevels(difficulty).find((l) => l.type === type && pred(l));
const choiceOf = (round, value) => round.spec.options.find((o) => o.label === value)?.id;

describe("difficulty configuration", () => {
  it("defines exactly the three requested difficulties", () => {
    assert.deepEqual(DIFFICULTY_IDS, ["easy", "avg", "mentalist"]);
    const pick = (d) => [d.name, d.levels, d.lives, d.seconds];
    assert.deepEqual(pick(DIFFICULTIES.easy), ["EASY AS FUCK", 10, 3, 15]);
    assert.deepEqual(pick(DIFFICULTIES.avg), ["TOUGH LUCK", 12, 3, 12]);
    assert.deepEqual(pick(DIFFICULTIES.mentalist), ["MENTALIST", 15, 2, 15]);
    assert.deepEqual(DIFFICULTY_IDS.map((id) => DIFFICULTIES[id].points), [100, 150, 250]);
    assert.throws(() => getDifficulty("nightmare"));
  });

  it("each difficulty has its own level set of the configured size", () => {
    for (const id of DIFFICULTY_IDS) {
      const levels = getLevels(id);
      assert.equal(levels.length, DIFFICULTIES[id].levels, id);
      levels.forEach((l, i) => {
        assert.equal(l.number, i + 1);
        assert.equal(l.difficulty, id);
        assert.equal(l.id, `${id}-${i + 1}`);
        assert.ok(l.text?.type, `${l.id} has a name`);
      });
      assert.ok(Object.isFrozen(levels) && Object.isFrozen(levels[0].params), "level data is immutable");
    }
  });

  it("never uses the same mechanic in two consecutive levels", () => {
    for (const id of DIFFICULTY_IDS) {
      const types = getLevels(id).map((l) => l.type);
      types.slice(1).forEach((t, i) => assert.notEqual(t, types[i], `${id} levels ${i + 1}-${i + 2}`));
    }
  });

  it("level sets use a variety of mechanics, with Mentalist the most varied", () => {
    const variety = (id) => new Set(getLevels(id).map((l) => l.type)).size;
    assert.ok(variety("easy") >= 6);
    assert.ok(variety("avg") >= 10);
    assert.ok(variety("mentalist") >= 12);
  });

  it("level metadata and overtime come from the difficulty", () => {
    const meta = levelMeta(getLevel("mentalist", 3));
    assert.deepEqual([meta.number, meta.difficulty, meta.count], [3, "mentalist", 15]);
    assert.deepEqual(overtimeLevels("easy"), [6, 7, 8, 9, 10]);
    assert.equal(maxSurvivalRounds("avg"), 27);
  });
});

describe("every level of every difficulty is fair", () => {
  for (const id of DIFFICULTY_IDS) {
    for (const level of getLevels(id)) {
      it(`${level.id} ${level.text.type} (${level.type})`, () => {
        const limit = DIFFICULTIES[id].seconds * 1000;
        for (let seed = 1; seed <= SEEDS; seed += 1) {
          const memory = seed % 2 ? { vault: "4721" } : {};
          const round = buildRound(level, { rng: seededRng(seed * 7919 + level.number * 31 + id.length), memory });
          // Timing comes from the difficulty, never from the level.
          assert.equal(round.durationMs, limit);
          assert.ok(round.minWindowMs <= limit - MIN_ANSWER_WINDOW_MS, "at least 2.5 s to answer");
          assert.equal(verifyRound(round.challenge, round, limit), null);
          const solved = round.challenge.solve(ctx(round));
          const timeout = round.challenge.timeout(ctx(round));
          const verdicts = round.challenge.candidates(ctx(round)).map((c) => check(round, c.submission, c.atMs));
          if (solved) {
            const v = check(round, solved.submission, solved.atMs);
            assert.ok(v.valid && v.correct, `seed ${seed}: ${v.reason}`);
            assert.equal(verdicts.filter((v2) => v2.valid && v2.correct).length, 1, `seed ${seed}: exactly one correct answer`);
            assert.equal(timeout.correct, false);
          } else {
            assert.equal(timeout.correct, true, "do-nothing level");
            assert.equal(verdicts.filter((v2) => v2.correct).length, 0);
          }
          assert.equal(typeof round.challenge.solution(ctx(round)), "string");
          // The public spec never carries the answer key.
          for (const o of round.spec.options || []) assert.ok(!Object.hasOwn(o, "value"), "spec leaks an option's answer value");
        }
      });
    }
  }
});

describe("independent answer checks (not using the generator's own key)", () => {
  it("numseq: every rule family the game knows predicts the same next number", () => {
    for (const tier of ["avg", "hard"]) {
      const level = findLevel(tier === "hard" ? "mentalist" : "avg", "numseq");
      for (let s = 1; s <= 80; s += 1) {
        const round = buildRound(level, { rng: seededRng(s) });
        const terms = round.spec.stages[0].token.items.filter((t) => t.t === "num").map((t) => t.n);
        const predictions = [...sequencePredictions(terms)];
        assert.equal(predictions.length, 1, `${terms} is ambiguous`);
        assert.equal(check(round, { choice: choiceOf(round, String(predictions[0])) }, 100).correct, true);
      }
    }
  });

  it("pattern: the next element follows from the cycle shown", () => {
    for (const difficulty of ["easy", "mentalist"]) {
      const level = findLevel(difficulty, "pattern");
      for (let s = 1; s <= 60; s += 1) {
        const round = buildRound(level, { rng: seededRng(s) });
        const shown = round.spec.stages[0].token.items.filter((t) => t.t === "shape");
        // Smallest shape period and colour period consistent with what is shown.
        const period = (vals) => { for (let p = 1; p < vals.length; p += 1) if (vals.every((v, i) => i < p || v === vals[i - p])) return p; return vals.length; };
        const shapes = shown.map((t) => t.shape);
        const colors = shown.map((t) => t.color);
        const next = { shape: shapes[shapes.length - period(shapes)], color: colors[colors.length - period(colors)] };
        const right = round.spec.options.filter((o) => o.token.shape === next.shape && o.token.color === next.color);
        assert.equal(right.length, 1);
        assert.equal(check(round, { choice: right[0].id }, 100).correct, true);
      }
    }
  });

  it("stroop: ink is the answer even when the buttons are painted wrong", () => {
    const level = findLevel("mentalist", "stroop");
    for (let s = 1; s <= 40; s += 1) {
      const round = buildRound(level, { rng: seededRng(s) });
      const word = round.spec.stages[0].token;
      assert.notEqual(COLOR_NAMES[word.ink], word.text, "word and ink always differ");
      for (const o of round.spec.options) assert.notEqual(COLOR_NAMES[o.color], o.label, "deranged button paint");
      assert.equal(check(round, { choice: choiceOf(round, COLOR_NAMES[word.ink]) }, 100).correct, true);
      assert.equal(check(round, { choice: choiceOf(round, word.text) }, 100).correct, false);
    }
  });

  it("switch: answers follow the frame rules", () => {
    const level = findLevel("mentalist", "switch");
    for (let s = 1; s <= 40; s += 1) {
      const round = buildRound(level, { rng: seededRng(s) });
      const truth = round.spec.items.map(({ frame, value }) => {
        if (frame === "red") return Number(value) % 2 === 1;
        if (frame === "blue") return "AEIOU".includes(value);
        return Number(value) > 5;
      });
      assert.equal(check(round, { answers: truth }, 2000).correct, true);
      assert.equal(check(round, { answers: truth.map((v, i) => (i === 0 ? !v : v)) }, 2000).correct, false);
      assert.equal(check(round, { answers: truth.slice(1) }, 2000).valid, false);
      assert.ok(truth.includes(true) && truth.includes(false), "never all-YES or all-NO");
      assert.deepEqual(Object.keys(SWITCH_RULES), ["red", "blue", "yellow"]);
    }
  });

  it("recall: the asked word is read from the displayed order", () => {
    for (const ask of ["index", "after"]) {
      const level = getLevels(ask === "after" ? "mentalist" : "avg").find((l) => l.type === "recall");
      for (let s = 1; s <= 30; s += 1) {
        const round = buildRound(level, { rng: seededRng(s) });
        const words = round.spec.stages.map((st) => st.token.text);
        let expected;
        if (ask === "after") expected = words[words.indexOf(round.spec.prompt.match(/AFTER (\w+)\?/)[1]) + 1];
        else expected = words[["1ST", "2ND", "3RD", "4TH"].indexOf(round.spec.prompt.match(/THE (\w+) WORD/)[1])];
        assert.equal(check(round, { choice: choiceOf(round, expected) }, round.key.askAt + 10).correct, true);
        assert.equal(check(round, { choice: choiceOf(round, expected) }, round.key.askAt - 500).correct, false, "answering during the memorise phase is early");
      }
    }
  });

  it("symbol math: the expression evaluates with the key shown", () => {
    const level = findLevel("mentalist", "symbolmap");
    for (let s = 1; s <= 40; s += 1) {
      const round = buildRound(level, { rng: seededRng(s) });
      const map = Object.fromEntries(round.spec.stages[0].token.items.map((t) => t.text.split(" = ")).map(([k, v]) => [k, Number(v)]));
      const parts = round.spec.prompt.replace(" = ?", "").split(" ");
      let total = map[parts[0]];
      for (let i = 1; i < parts.length; i += 2) total += parts[i] === "+" ? map[parts[i + 1]] : -map[parts[i + 1]];
      assert.equal(check(round, { choice: choiceOf(round, String(total)) }, round.key.askAt + 10).correct, true);
    }
  });

  it("vault: recalls the code planted in an earlier round of the same match", () => {
    const plant = getLevels("mentalist").find((l) => l.plantVault);
    const vault = findLevel("mentalist", "vault");
    assert.ok(plant.number < vault.number, "the code is planted before it is asked for");
    const planted = buildRound(plant, { rng: seededRng(5) });
    assert.match(planted.remember.vault, /^\d{4}$/);
    assert.equal(planted.spec.banner.value.replace(/ /g, ""), planted.remember.vault);
    const asked = buildRound(vault, { rng: seededRng(6), memory: { vault: planted.remember.vault } });
    assert.equal(asked.spec.stages.length, 0, "the code is NOT shown again");
    assert.equal(check(asked, { choice: choiceOf(asked, planted.remember.vault.split("").join(" ")) }, 100).correct, true);
    // Practising the vault level alone shows a code first, so it stays fair.
    const practice = buildRound(vault, { rng: seededRng(7), memory: {} });
    assert.equal(practice.spec.stages.length, 1);
  });
});

describe("existing mechanics keep their rules", () => {
  it("forbidden button: red is wrong, green is right", () => {
    const round = buildRound(getLevel("easy", 1), { rng: seededRng(1) });
    assert.equal(check(round, { choice: "red" }, 100).correct, false);
    assert.equal(check(round, { choice: "green" }, 100).correct, true);
  });

  it("restraint: doing nothing is the only right move", () => {
    const round = buildRound(findLevel("easy", "choice", (l) => l.params.timeoutCorrect), { rng: seededRng(1) });
    assert.equal(round.challenge.timeout(ctx(round)).correct, true);
    for (const b of round.spec.buttons) assert.equal(check(round, { choice: b.id }, 500).correct, false);
  });

  it("mind trick: the mismatched button moves between rounds and is the answer", () => {
    const targets = new Set();
    for (let s = 1; s <= 30; s += 1) {
      const round = buildRound(findLevel("avg", "choice", (l) => l.params.mismatch), { rng: seededRng(s) });
      const mismatched = round.spec.buttons.filter((b) => b.label.toLowerCase() !== b.color);
      assert.equal(mismatched.length, 1);
      targets.add(mismatched[0].id);
      assert.equal(check(round, { choice: mismatched[0].id }, 100).correct, true);
    }
    assert.ok(targets.size > 1);
  });

  it("signal: early presses are mistakes on the client report and the server clock", () => {
    const round = buildRound(findLevel("easy", "signal"), { rng: seededRng(3) });
    const at = round.key.signalAt;
    assert.equal(check(round, { press: true }, at - 800).correct, false);
    assert.equal(check(round, { press: true }, at + 300, at - 100).correct, false);
    assert.equal(check(round, { press: true }, at - 300, at + 300).correct, false);
    assert.equal(check(round, { press: true }, at + 200, at + 150).correct, true);
  });

  it("lightning decoy: faster reactions earn more, latency credit is bounded", () => {
    const round = buildRound(findLevel("mentalist", "signal"), { rng: seededRng(4) });
    const at = round.key.signalAt;
    const fast = check(round, { press: true }, at + 180, at + 160);
    const slow = check(round, { press: true }, at + 520, at + 500);
    assert.ok(fast.correct && slow.correct && fast.bonus > slow.bonus);
    assert.ok(check(round, { press: true }, at + 900, at + 1).reactionMs >= 600);
  });

  it("reverse psychology: always exactly one correct button", () => {
    for (let s = 1; s <= 200; s += 1) {
      const round = buildRound(findLevel("avg", "opposite"), { rng: seededRng(s), ramp: s % 3 });
      assert.equal(round.spec.buttons.map((b) => check(round, { choice: b.id }, 100).correct).filter(Boolean).length, 1);
    }
  });

  it("fake alert: fakes are mistakes; the genuine one only counts once visible", () => {
    const round = buildRound(findLevel("avg", "alerts"), { rng: seededRng(9) });
    const { genuineId, genuineAt, fakeIds } = round.key;
    assert.equal(round.spec.signals.filter((s) => s.color === "red" && s.label === "ALERT").length, 1);
    assert.equal(check(round, { signal: fakeIds[0] }, genuineAt + 100).correct, false);
    assert.equal(check(round, { signal: genuineId }, genuineAt - 500).correct, false);
    assert.equal(check(round, { signal: genuineId }, genuineAt + 300).correct, true);
    assert.equal(check(round, { signal: "nope" }, genuineAt + 300).valid, false);
  });

  it("memory: sequence grows with overtime ramp; backwards levels expect the reverse", () => {
    const trap = findLevel("avg", "sequence");
    assert.equal(buildRound(trap, { rng: seededRng(1) }).spec.sequence.length, 4);
    assert.equal(buildRound(trap, { rng: seededRng(1), ramp: 2 }).spec.sequence.length, 6);
    const back = buildRound(findLevel("mentalist", "sequence", (l) => l.params.direction === "backward"), { rng: seededRng(2) });
    assert.deepEqual(back.key.expected, [...back.spec.sequence].reverse());
  });

  it("final chaos: GO gate with decoys; pressing before GO is a mistake", () => {
    for (let s = 1; s <= 30; s += 1) {
      const round = buildRound(getLevel("mentalist", 15), { rng: seededRng(s) });
      const { spec } = round;
      assert.ok(spec.gate.signalAt > spec.hideAt);
      for (const d of spec.gate.decoys) assert.ok(d.at < spec.gate.signalAt && d.color !== "green");
      assert.equal(check(round, { sequence: [spec.colors[0]], firstInputMs: spec.gate.signalAt - 300 }, spec.gate.signalAt - 250).correct, false);
    }
  });

  it("malformed submissions are invalid, never scored", () => {
    for (const id of DIFFICULTY_IDS) {
      for (const level of getLevels(id)) {
        const round = buildRound(level, { rng: seededRng(11) });
        for (const bad of [null, {}, { choice: 5 }, { choice: "purple" }, { signal: 1 }, { sequence: "red" }, { answers: "yes" }, { answers: [1, 2] }]) {
          const v = check(round, bad, 9000);
          if (v.valid) assert.equal(v.correct, false, `${level.id} accepted ${JSON.stringify(bad)}`);
        }
      }
    }
  });

  it("registry exposes every type used by a level", () => {
    for (const id of DIFFICULTY_IDS) for (const level of getLevels(id)) assert.ok(getChallenge(level.type));
    assert.throws(() => getChallenge("nope"));
  });
});
