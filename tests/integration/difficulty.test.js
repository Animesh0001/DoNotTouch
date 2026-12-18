import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DIFFICULTIES } from "../../shared/difficulties.js";
import { MODE_IDS } from "../../shared/modes.js";
import { writeUnlocks } from "../../server/security/unlock.js";
import { answerFor, request, setupMatch, setupRoom, sleep, startServer, waitFor } from "../helpers.js";

async function play(ctx, code, player, opts = {}) {
  const a = answerFor(ctx.rooms, code, opts);
  if (!a.answer) return null;
  const wait = a.waitUntil - Date.now();
  if (wait > 0) await sleep(wait);
  return request(player.socket, "game:answer", { roundId: a.roundId, answer: a.answer, clientElapsedMs: a.clientElapsedMs });
}

/** Plays a solo run: answers each round with `decide(round) -> "right" | "wrong" | "skip"`. */
function autoplaySolo(ctx, socket, decide = () => "right") {
  socket.on("game:round", (r) => {
    const code = [...ctx.rooms.rooms.values()].find((room) => room.solo && [...room.players.values()].some((p) => p.socketId === socket.id))?.code;
    if (!code) return;
    const choice = decide(r);
    if (choice === "skip") return;
    play(ctx, code, { socket }, { wrong: choice === "wrong" });
  });
}

describe("lobby difficulty", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [1, 2] } }); });
  after(async () => { await ctx.stop(); });

  it("only the host sets it, only in the lobby, and everyone sees the change", async () => {
    const room = await setupRoom(ctx, 2);
    const [host, p2, p3] = room.players;
    assert.equal(ctx.rooms.publicState(ctx.rooms.rooms.get(room.code)).difficulty, "easy", "default difficulty");
    assert.deepEqual(await request(p2.socket, "room:difficulty", { difficulty: "mentalist" }), { ok: false, error: "NOT_HOST" });
    for (const bad of ["hard", "__proto__", "", 3, null]) {
      assert.deepEqual(await request(host.socket, "room:difficulty", { difficulty: bad }), { ok: false, error: "INVALID_DIFFICULTY" });
    }
    const seen = Promise.all([p2, p3].map((p) => waitFor(p.socket, "room:state", (st) => st.difficulty === "mentalist")));
    assert.equal((await request(host.socket, "room:difficulty", { difficulty: "mentalist" })).ok, true);
    await seen;

    const started = waitFor(p2.socket, "game:start");
    assert.equal((await request(host.socket, "room:start")).ok, true);
    const start = await started;
    assert.equal(start.difficulty.id, "mentalist");
    // Locked for the whole match.
    assert.deepEqual(await request(host.socket, "room:difficulty", { difficulty: "easy" }), { ok: false, error: "BAD_STATE" });
    assert.equal(ctx.rooms.rooms.get(room.code).game.difficulty.id, "mentalist");
  });
});

describe("every mode at every difficulty", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [1, 2] } }); });
  after(async () => { await ctx.stop(); });

  for (const mode of MODE_IDS) {
    for (const d of Object.values(DIFFICULTIES)) {
      it(`${mode} × ${d.id}`, { timeout: 150000 }, async () => {
        const room = await setupMatch(ctx, 1, { mode, difficulty: d.id });
        const [p1, p2] = room.players;
        // p1 always right. In Last One Standing p2 is always wrong so the match ends.
        const p2Wrong = mode === "survival";
        p1.socket.on("game:round", (r) => !r.spectating && play(ctx, room.code, p1));
        p2.socket.on("game:round", (r) => !r.spectating && play(ctx, room.code, p2, { wrong: p2Wrong }));
        const reveals = [];
        p1.socket.on("game:reveal", (rev) => reveals.push(rev));
        const started = waitFor(p1.socket, "game:start");
        const over = waitFor(p1.socket, "game:over", () => true, 140000);
        assert.equal((await request(room.host.socket, "room:start")).ok, true);
        const start = await started;
        assert.equal(start.mode, mode);
        assert.equal(start.difficulty.id, d.id);
        assert.ok(start.players.every((p) => p.lives === d.lives));
        const summary = await over;
        assert.equal(summary.difficulty.id, d.id);
        assert.equal(summary.mode, mode);
        if (p2Wrong) assert.deepEqual(summary.winnerIds, [p1.playerId]);
        else assert.ok(summary.winnerIds.length >= 1, "perfect play by both: either may win on speed bonus (or tie)");
        const loser = summary.rankings.find((r) => r.id === p2.playerId);
        if (p2Wrong) {
          // Eliminated after exactly as many mistakes as the difficulty has lives.
          assert.equal(loser.alive, false);
          assert.equal(loser.mistakes, d.lives);
          const out = reveals.find((rev) => rev.eliminated.some((e) => e.id === p2.playerId));
          assert.equal(out.index, d.lives - 1);
        } else {
          assert.equal(loser.mistakes, 0);
        }
        // Lives in every scoreboard stay within the difficulty's range.
        for (const rev of reveals) for (const p of rev.players) assert.ok(p.lives >= 0 && p.lives <= d.lives && p.maxLives === d.lives);
        await sleep(20);
        assert.equal(ctx.rooms.rooms.get(room.code).status, "lobby");
        assert.equal(ctx.rooms.rooms.get(room.code).game, null, "session (and its timers) released");
      });
    }
  }
});

describe("lives and knock-outs follow the difficulty", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [1, 2, 3, 4] } }); });
  after(async () => { await ctx.stop(); });

  it("Mentalist: two mistakes knock a player out in Classic", { timeout: 60000 }, async () => {
    const room = await setupMatch(ctx, 1, { difficulty: "mentalist" });
    const [p1, p2] = room.players;
    p1.socket.on("game:round", () => play(ctx, room.code, p1));
    p2.socket.on("game:round", (r) => !r.spectating && play(ctx, room.code, p2, { wrong: true }));
    const knocked = waitFor(p1.socket, "game:reveal", (rev) => rev.eliminated.length > 0, 50000);
    await request(room.host.socket, "room:start");
    const rev = await knocked;
    assert.equal(rev.index, 1, "second round");
    assert.equal(rev.eliminated[0].id, p2.playerId);
    assert.equal(rev.players.find((p) => p.id === p2.playerId).lives, 0);
    assert.deepEqual(rev.lifeLost, [p2.playerId]);
  });
});

describe("the Mentalist clock really runs for 15 seconds", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [1] } }); });
  after(async () => { await ctx.stop(); });

  it("multiplayer: one shared deadline, an answer at 12 s counts, silence times out at 15 s", { timeout: 40000 }, async () => {
    const room = await setupMatch(ctx, 1, { difficulty: "mentalist" });
    const [p1, p2] = room.players;
    const rounds = Promise.all([p1, p2].map((p) => waitFor(p.socket, "game:round")));
    const revealed = waitFor(p1.socket, "game:reveal", () => true, 25000).then((rev) => ({ rev, at: Date.now() }));
    await request(room.host.socket, "room:start");
    const [r1, r2] = await rounds;
    assert.deepEqual([r2.startsAt, r2.deadline, r2.timeLimitMs], [r1.startsAt, r1.deadline, r1.timeLimitMs], "same clock for everyone");
    assert.equal(r1.deadline - r1.startsAt, 15000);
    const a = answerFor(ctx.rooms, room.code);
    await sleep(r1.startsAt + 12000 - Date.now());
    const res = await request(p1.socket, "game:answer", { roundId: a.roundId, answer: a.answer, clientElapsedMs: 12000 });
    assert.equal(res.ok && res.correct, true, JSON.stringify(res));
    assert.ok(res.points >= 250 && res.points <= 280, `250 base plus the bonus for the ~3 s left (got ${res.points})`);
    const { rev, at } = await revealed;
    assert.ok(at >= r1.deadline && at < r1.deadline + 1000, `closed ${at - r1.startsAt} ms after the start`);
    assert.deepEqual(rev.lifeLost, [p2.playerId], "only the silent player loses a life");
    const late = await request(p2.socket, "game:answer", { roundId: a.roundId, answer: a.answer, clientElapsedMs: 14000 });
    assert.equal(late.ok, false, "an answer after the deadline is refused, whatever time the client claims");
  });

  it("solo: silence costs a life at 15 s, not before", { timeout: 40000 }, async () => {
    const socket = await ctx.connect();
    const round = waitFor(socket, "game:round");
    const revealed = waitFor(socket, "game:reveal", () => true, 25000).then((rev) => ({ rev, at: Date.now() }));
    assert.equal((await request(socket, "solo:start", { difficulty: "mentalist" })).ok, true);
    const r = await round;
    assert.equal(r.deadline - r.startsAt, 15000);
    const { rev, at } = await revealed;
    assert.ok(at >= r.deadline && at < r.deadline + 1000, `closed ${at - r.startsAt} ms after the start`);
    assert.equal(rev.lifeLost.length, 1);
  });
});

describe("large rooms and host loss mid-match", () => {
  let ctx;
  before(async () => { ctx = await startServer({ gameOptions: { levels: [1, 2, 3] } }); });
  after(async () => { await ctx.stop(); });

  it("8 players at Mentalist in Chaos: one shared round, one result each", { timeout: 90000 }, async () => {
    const room = await setupMatch(ctx, 7, { mode: "chaos", difficulty: "mentalist" });
    assert.equal(room.players.length, 8);
    const roundsByPlayer = new Map();
    for (const p of room.players) {
      roundsByPlayer.set(p.playerId, []);
      p.socket.on("game:round", (r) => { roundsByPlayer.get(p.playerId).push(r); play(ctx, room.code, p); });
    }
    const over = waitFor(room.host.socket, "game:over", () => true, 85000);
    await request(room.host.socket, "room:start");
    const summary = await over;
    assert.equal(summary.rankings.length, 8);
    for (let i = 0; i < 3; i += 1) {
      const round = [...roundsByPlayer.values()].map((list) => list[i]);
      assert.equal(new Set(round.map((r) => r.roundId)).size, 1);
      assert.equal(new Set(round.map((r) => JSON.stringify(r.spec))).size, 1);
    }
    for (const row of summary.rankings) assert.equal(row.mistakes, 0, "modifiers never made a round unwinnable");
  });

  it("the match continues and finishes when the host drops mid-match", { timeout: 60000 }, async () => {
    const room = await setupMatch(ctx, 2, { difficulty: "avg" });
    const [host, p2, p3] = room.players;
    for (const p of [p2, p3]) p.socket.on("game:round", () => play(ctx, room.code, p));
    const firstRound = waitFor(p2.socket, "game:round");
    const migrated = waitFor(p2.socket, "room:host");
    const over = waitFor(p2.socket, "game:over", () => true, 55000);
    await request(host.socket, "room:start");
    await firstRound;
    host.socket.disconnect();
    const evt = await migrated;
    assert.equal(evt.hostId, p2.playerId);
    const summary = await over;
    assert.equal(summary.rounds, 3);
    assert.equal(summary.rankings.find((r) => r.id === host.playerId).correct, 0);
    await sleep(20);
    assert.equal(ctx.rooms.rooms.get(room.code).hostId, p2.playerId);
  });
});

describe("solo runs are server-authoritative", () => {
  let ctx;
  before(async () => { ctx = await startServer({ env: { UNLOCK_SECRET: "integration-test-secret" } }); });
  after(async () => { await ctx.stop(); });

  it("starts at level 1 with the difficulty's lives and time, and unlocks levels as they are reached", { timeout: 60000 }, async () => {
    const socket = await ctx.connect();
    const unlocks = [];
    socket.on("solo:unlock", (u) => unlocks.push(u));
    // Right twice, then wrong until game over (Mentalist: 2 lives).
    let n = 0;
    autoplaySolo(ctx, socket, () => (n++ < 2 ? "right" : "wrong"));
    const started = waitFor(socket, "game:start");
    const over = waitFor(socket, "game:over", () => true, 55000);
    const res = await request(socket, "solo:start", { difficulty: "mentalist" });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.room.solo, true);
    const start = await started;
    assert.equal(start.mode, "solo");
    assert.deepEqual([start.difficulty.lives, start.difficulty.seconds, start.totalRounds], [2, 15, 15]);
    assert.equal(start.plan[0].number, 1);
    const summary = await over;
    assert.equal(summary.completed, false);
    assert.equal(summary.rounds, 4, "2 right + 2 wrong");
    assert.equal(summary.rankings[0].lives, 0);
    assert.deepEqual(unlocks.map((u) => u.progress.mentalist), [2, 3, 4]);
    // The room is gone and could never be joined by anyone else.
    await sleep(20);
    assert.equal(ctx.rooms.rooms.has(res.code), false);
  });

  it("solo rooms are private and their difficulty is fixed", async () => {
    const socket = await ctx.connect();
    const res = await request(socket, "solo:start", { difficulty: "avg" });
    const other = await ctx.connect();
    assert.deepEqual(await request(other, "room:join", { code: res.code, name: "Intruder" }), { ok: false, error: "ROOM_NOT_FOUND" });
    assert.deepEqual(await request(socket, "room:difficulty", { difficulty: "easy" }), { ok: false, error: "BAD_STATE" });
    assert.deepEqual(await request(socket, "room:start"), { ok: false, error: "BAD_STATE" });
    await request(socket, "room:leave");
    assert.equal(ctx.rooms.rooms.has(res.code), false);
  });

  it("locked levels can't be practised; unlocked ones can, as a single level", { timeout: 30000 }, async () => {
    const socket = await ctx.connect();
    assert.deepEqual(await request(socket, "solo:start", { difficulty: "easy", level: 4 }), { ok: false, error: "LEVEL_LOCKED" });
    assert.deepEqual(await request(socket, "solo:start", { difficulty: "nightmare" }), { ok: false, error: "INVALID_DIFFICULTY" });
    for (const bad of [0, 11, 2.5, "3"]) assert.deepEqual(await request(socket, "solo:start", { difficulty: "easy", level: bad }), { ok: false, error: "BAD_REQUEST" });
    // A token signed with another key (or edited) unlocks nothing.
    const forged = writeUnlocks("some-other-secret-value", { easy: 10 });
    assert.deepEqual(await request(socket, "solo:start", { difficulty: "easy", level: 4, unlockToken: forged }), { ok: false, error: "LEVEL_LOCKED" });
    // A genuine token for level 5 lets the player practise levels 1–5 only.
    const token = writeUnlocks("integration-test-secret", { easy: 5 });
    assert.deepEqual(await request(socket, "solo:start", { difficulty: "easy", level: 6, unlockToken: token }), { ok: false, error: "LEVEL_LOCKED" });
    autoplaySolo(ctx, socket);
    const round = waitFor(socket, "game:round");
    const over = waitFor(socket, "game:over", () => true, 25000);
    const res = await request(socket, "solo:start", { difficulty: "easy", level: 5, unlockToken: token });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.progress.easy, 5);
    assert.equal((await round).level.number, 5);
    const summary = await over;
    assert.equal(summary.totalLevels, 1);
    assert.equal(summary.rankings[0].correct, 1);
  });

  it("a solo player who reconnects mid-run gets their round back", { timeout: 30000 }, async () => {
    const socket = await ctx.connect();
    const started = waitFor(socket, "game:round");
    const res = await request(socket, "solo:start", { difficulty: "easy" });
    const r = await started;
    socket.disconnect();
    await sleep(30);
    const back = await ctx.connect();
    const again = await request(back, "room:rejoin", { code: res.code, token: res.token });
    assert.equal(again.ok, true);
    assert.equal(again.game.round.roundId, r.roundId);
    assert.equal(again.game.difficulty.id, "easy");
    await request(back, "room:leave");
  });
});
