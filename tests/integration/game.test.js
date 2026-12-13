import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DIFFICULTIES } from "../../shared/difficulties.js";
import { answerFor, request, setupMatch, setupRoom, sleep, startServer, waitFor } from "../helpers.js";

// Answers the current round for one player, waiting for any signal first.
async function play(ctx, code, player, opts = {}) {
  const a = answerFor(ctx.rooms, code, opts);
  if (!a.answer) return null;
  const wait = a.waitUntil - Date.now();
  if (wait > 0) await sleep(wait);
  return request(player.socket, "game:answer", { roundId: a.roundId, answer: a.answer, clientElapsedMs: a.clientElapsedMs });
}

async function startGame(ctx, room) {
  const first = waitFor(room.host.socket, "game:round");
  const res = await request(room.host.socket, "room:start");
  assert.equal(res.ok, true, res.error);
  return first;
}

describe("multiplayer game flow", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [4, 1, 6] } }); });
  after(async () => { await ctx.stop(); });

  it("classic: same challenge for everyone, server-side scoring, synced scoreboards", async () => {
    const room = await setupRoom(ctx, 2);
    const [p1, p2, p3] = room.players;
    const r1s = await Promise.all([startGame(ctx, room), waitFor(p2.socket, "game:round"), waitFor(p3.socket, "game:round")]);
    // Everyone receives the same round id, spec and timing.
    assert.equal(new Set(r1s.map((r) => r.roundId)).size, 1);
    assert.equal(new Set(r1s.map((r) => JSON.stringify(r.spec))).size, 1);
    assert.equal(new Set(r1s.map((r) => r.deadline)).size, 1);
    assert.equal(JSON.stringify(r1s[0]).includes("correct"), false, "answer keys never leave the server");

    await sleep(Math.max(0, r1s[0].startsAt - Date.now()) + 5);
    // Simultaneous answers: one right, one wrong, one never answers (timeout).
    const reveal = waitFor(p1.socket, "game:reveal", () => true, 20000); // p3 never answers: closes at the 15 s deadline
    const [a1, a2] = await Promise.all([play(ctx, room.code, p1), play(ctx, room.code, p2, { wrong: true })]);
    assert.equal(a1.ok && a1.correct, true);
    assert.ok(a1.points > 100, "speed bonus applied");
    assert.equal(a2.ok && a2.correct, false);
    const rev = await reveal;
    assert.equal(rev.results[p3.playerId].timedOut, true);
    const byId = Object.fromEntries(rev.players.map((p) => [p.id, p]));
    assert.equal(byId[p1.playerId].score, a1.points);
    assert.equal(byId[p2.playerId].lives, 2);
    assert.equal(byId[p3.playerId].lives, 2);
    assert.equal(typeof rev.solution, "string");
  });

  it("rejects duplicate, late, wrong-round and forged-score submissions", async () => {
    const room = await setupRoom(ctx, 1);
    const [p1, p2] = room.players;
    const round = await startGame(ctx, room);
    const early = await request(p1.socket, "game:answer", { roundId: round.roundId, answer: { choice: "blue" } });
    assert.deepEqual(early, { ok: false, error: "NOT_STARTED" });
    await sleep(Math.max(0, round.startsAt - Date.now()) + 5);
    const first = await play(ctx, room.code, p1);
    assert.equal(first.ok, true);
    const dup = await play(ctx, room.code, p1);
    assert.deepEqual(dup, { ok: false, error: "DUPLICATE" });
    const wrongRound = await request(p2.socket, "game:answer", { roundId: "not-a-round", answer: { choice: "blue" } });
    assert.deepEqual(wrongRound, { ok: false, error: "ROUND_CLOSED" });
    // Extra fields such as a self-reported score are ignored.
    const revealed = waitFor(p1.socket, "game:reveal");
    const forged = await request(p2.socket, "game:answer", { roundId: round.roundId, answer: { choice: "red", score: 99999 }, points: 99999, correct: true });
    assert.equal(forged.correct, false);
    const game = ctx.rooms.rooms.get(room.code).game;
    await revealed;
    assert.ok(game.players.get(p2.playerId).score === 0);
    // After the round closes, answers are refused.
    const late = await request(p2.socket, "game:answer", { roundId: round.roundId, answer: { choice: "blue" } });
    assert.deepEqual(late, { ok: false, error: "ROUND_CLOSED" });
  });

  it("refuses an answer that arrives after that player's deadline", async () => {
    const room = await setupRoom(ctx, 1);
    const round = await startGame(ctx, room);
    const game = ctx.rooms.rooms.get(room.code).game;
    const a = answerFor(ctx.rooms, room.code);
    // Simulate a submission received after the deadline + grace while the round is still open.
    const res = game.submit(room.players[0].playerId, { roundId: round.roundId, answer: a.answer, clientElapsedMs: 100 }, round.deadline + 1000);
    assert.deepEqual(res, { ok: false, error: "LATE" });
  });

  it("classic: full match ends with rankings and the room returns to the lobby", async () => {
    const room = await setupRoom(ctx, 1);
    const [p1, p2] = room.players;
    const over = waitFor(p2.socket, "game:over", () => true, 15000);
    p1.socket.on("game:round", () => play(ctx, room.code, p1));
    p2.socket.on("game:round", () => play(ctx, room.code, p2, { wrong: true }));
    await startGame(ctx, room);
    const summary = await over;
    p1.socket.off("game:round");
    p2.socket.off("game:round");
    assert.equal(summary.mode, "classic");
    assert.deepEqual(summary.winnerIds, [p1.playerId]);
    assert.equal(summary.rankings[0].correct, 3);
    assert.equal(summary.rankings[1].mistakes, 3);
    await sleep(20);
    const state = ctx.rooms.publicState(ctx.rooms.rooms.get(room.code));
    assert.equal(state.status, "lobby");
    assert.ok(state.lastResults);
  });
});

describe("last one standing", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [4, 1, 6, 3, 7] } }); });
  after(async () => { await ctx.stop(); });

  it("eliminates players at zero lives, turns them into spectators and crowns the survivor", async () => {
    const room = await setupRoom(ctx, 2, { mode: "survival" });
    const [p1, p2, p3] = room.players;
    const eliminations = [];
    p1.socket.on("game:reveal", (rev) => eliminations.push(...rev.eliminated.map((e) => e.id)));
    let spectatorRound = null;
    // p1 always right, p2 always wrong, p3 right until it's alone with p1.
    p1.socket.on("game:round", () => play(ctx, room.code, p1));
    p2.socket.on("game:round", (r) => (r.spectating ? (spectatorRound = r) : play(ctx, room.code, p2, { wrong: true })));
    p3.socket.on("game:round", (r) => !r.spectating && play(ctx, room.code, p3, { wrong: r.index >= 1 }));
    const over = waitFor(p1.socket, "game:over", () => true, 20000);
    await startGame(ctx, room);
    const summary = await over;
    assert.ok(eliminations.includes(p2.playerId));
    assert.ok(eliminations.includes(p3.playerId));
    assert.ok(spectatorRound, "eliminated player kept receiving rounds as a spectator");
    const blocked = await request(p2.socket, "game:answer", { roundId: spectatorRound.roundId, answer: { choice: "blue" } });
    assert.equal(blocked.ok, false);
    assert.deepEqual(summary.winnerIds, [p1.playerId]);
    assert.equal(summary.rankings[0].alive, true);
    assert.equal(summary.rankings[1].id, p3.playerId, "p3 outlasted p2");
  });
});

describe("chaos battle", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [4, 2, 3, 1, 6, 7, 5, 9] } }); });
  after(async () => { await ctx.stop(); });

  it("assigns personal modifiers without affecting other players' validation", async () => {
    const room = await setupRoom(ctx, 3, { mode: "chaos" });
    const seen = new Map();
    for (const p of room.players) {
      p.socket.on("game:round", (r) => {
        seen.set(`${p.playerId}:${r.index}`, r);
        play(ctx, room.code, p);
      });
    }
    const over = waitFor(room.host.socket, "game:over", () => true, 30000);
    await startGame(ctx, room);
    const summary = await over;
    const rounds = [...seen.values()];
    const modifiers = rounds.map((x) => x.modifier?.id).filter(Boolean);
    assert.ok(modifiers.length > 0, "modifiers were assigned");
    for (const x of rounds.filter((y) => y.modifier?.id === "shortfuse")) {
      const base = rounds.find((y) => y.roundId === x.roundId && y.modifier?.id !== "shortfuse");
      if (base) assert.ok(x.deadline < base.deadline, "short fuse shortened only that player's deadline");
    }
    // Every round had the same spec for everyone regardless of modifier.
    const byRound = new Map();
    for (const x of rounds) {
      const k = JSON.stringify(x.spec);
      if (byRound.has(x.roundId)) assert.equal(byRound.get(x.roundId), k);
      byRound.set(x.roundId, k);
    }
    // Everyone answered correctly, so nobody lost a life whatever their modifier.
    for (const row of summary.rankings) assert.equal(row.mistakes, 0);
  });
});

describe("reconnection during gameplay", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [4, 1], timings: { countdownMs: 40, introMs: 30, introLongMs: 30, chaosIntroMs: 30, revealMs: 300, latencyGraceMs: 150 } } }); });
  after(async () => { await ctx.stop(); });

  it("restores the round, keeps the score and never duplicates the player", async () => {
    const room = await setupRoom(ctx, 1);
    const [p1, p2] = room.players;
    const r = await startGame(ctx, room);
    await sleep(Math.max(0, r.startsAt - Date.now()) + 5);
    const first = await play(ctx, room.code, p2);
    assert.equal(first.ok, true);
    p2.socket.disconnect();
    await sleep(30);
    const back = await ctx.connect();
    const res = await request(back, "room:rejoin", { code: room.code, token: p2.token });
    assert.equal(res.ok, true);
    assert.equal(res.playerId, p2.playerId);
    assert.ok(res.game, "snapshot included");
    assert.equal(res.game.round.roundId, r.roundId);
    assert.equal(res.game.yourResult.correct, true, "already-submitted answer is remembered");
    assert.equal(ctx.rooms.rooms.get(room.code).players.size, 2);
    // Resubmitting after reconnect is still a duplicate.
    const again = await request(back, "game:answer", { roundId: r.roundId, answer: { choice: "blue" } });
    assert.deepEqual(again, { ok: false, error: "DUPLICATE" });
    const rev = await waitFor(back, "game:reveal", () => true, 3000).catch(() => null) || null;
    const players = rev ? rev.players : ctx.rooms.rooms.get(room.code).game.scoreboard();
    assert.equal(players.filter((p) => p.id === p2.playerId).length, 1);
    assert.equal(players.length, 2);
    void p1;
  });

  it("a disconnected player times out instead of stalling the round", async () => {
    const room = await setupRoom(ctx, 1);
    const [p1, p2] = room.players;
    const r = await startGame(ctx, room);
    p2.socket.disconnect();
    await sleep(Math.max(0, r.startsAt - Date.now()) + 5);
    const reveal = waitFor(p1.socket, "game:reveal", () => true, 3000);
    await play(ctx, room.code, p1);
    const rev = await reveal; // closes as soon as every *connected* player answered
    assert.equal(rev.results[p2.playerId].timedOut, true);
  });
});

describe("every level of every difficulty through the server", () => {
  let ctx;
  before(async () => { ctx = await startServer(); });
  after(async () => { await ctx.stop(); });

  for (const d of Object.values(DIFFICULTIES)) {
    it(`${d.name}: plays levels 1–${d.levels} in order, every answer validated server-side`, { timeout: 150000 }, async () => {
      const room = await setupMatch(ctx, 1, { difficulty: d.id });
      const [p1, p2] = room.players;
      const levels = [];
      const verdicts = [];
      const rounds = [];
      p1.socket.on("game:round", async (r) => {
        levels.push(r.level.number);
        rounds.push(r);
        const res = await play(ctx, room.code, p1);
        if (res?.ok) verdicts.push([r.level.number, res.correct, res.reason]);
      });
      p2.socket.on("game:round", () => play(ctx, room.code, p2));
      const started = waitFor(p1.socket, "game:start");
      const over = waitFor(p1.socket, "game:over", () => true, 140000);
      const res = await request(room.host.socket, "room:start");
      assert.equal(res.ok, true, res.error);
      const start = await started;
      assert.deepEqual([start.difficulty.id, start.difficulty.lives, start.difficulty.seconds], [d.id, d.lives, d.seconds]);
      assert.ok(start.players.every((p) => p.lives === d.lives && p.maxLives === d.lives));
      const summary = await over;
      assert.deepEqual(levels, Array.from({ length: d.levels }, (_, i) => i + 1));
      for (const [n, ok, reason] of verdicts) assert.equal(ok, true, `level ${n}: ${reason}`);
      for (const r of rounds) {
        assert.equal(r.timeLimitMs, d.seconds * 1000);
        assert.equal(r.deadline - r.startsAt, d.seconds * 1000, "the deadline is the difficulty's time limit");
        assert.ok(r.answerAt >= r.startsAt && r.answerAt <= r.deadline - 2500);
      }
      // No timers survive a finished match.
      assert.equal(summary.difficulty.id, d.id);
      assert.equal(summary.rankings[0].correct, d.levels);
      assert.equal(summary.rankings[0].mistakes, 0);
      assert.equal(summary.completed, true);
    });
  }
});
