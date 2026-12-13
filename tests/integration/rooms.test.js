import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { io as ioClient } from "socket.io-client";
import { request, setupRoom, sleep, startServer, waitFor } from "../helpers.js";

describe("rooms", () => {
  let ctx;
  before(async () => { ctx = await startServer(); });
  after(async () => { await ctx.stop(); });

  it("health check responds with stats", async () => {
    const res = await fetch(`${ctx.url}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(typeof body.rooms, "number");
  });

  it("creates a room with a unique six-character code", async () => {
    const codes = new Set();
    for (let i = 0; i < 5; i += 1) {
      const s = await ctx.connect();
      const res = await request(s, "room:create", { name: `H${i}` });
      assert.equal(res.ok, true);
      assert.match(res.code, /^[A-Z0-9]{6}$/);
      assert.equal(res.room.hostId, res.playerId);
      assert.equal(typeof res.token, "string");
      codes.add(res.code);
      s.disconnect();
    }
    assert.equal(codes.size, 5);
  });

  it("two players join the same room and both see each other", async () => {
    const host = await ctx.connect();
    const created = await request(host, "room:create", { name: "Alice" });
    const guest = await ctx.connect();
    const seen = waitFor(host, "room:state", (s) => s.players.length === 2);
    const joined = await request(guest, "room:join", { code: created.code.toLowerCase(), name: "Bob" });
    assert.equal(joined.ok, true);
    const state = await seen;
    assert.deepEqual(state.players.map((p) => p.name), ["Alice", "Bob"]);
    assert.deepEqual(state.players.map((p) => p.isHost), [true, false]);
    assert.equal(state.players[1].initials, "BO");
    assert.equal(JSON.stringify(state).includes(created.token), false, "seat tokens are never broadcast");
  });

  it("supports exactly 8 players and rejects a 9th", async () => {
    const { code, players } = await setupRoom(ctx, 7);
    assert.equal(players.length, 8);
    assert.equal(ctx.rooms.rooms.get(code).players.size, 8);
    const ninth = await ctx.connect();
    const res = await request(ninth, "room:join", { code, name: "Ninth" });
    assert.deepEqual(res, { ok: false, error: "ROOM_FULL" });
  });

  it("rejects invalid and unknown room codes", async () => {
    const s = await ctx.connect();
    for (const code of ["", "ABC", "ABCDEFG", "!!!!!!", 123456, null]) {
      const res = await request(s, "room:join", { code, name: "X" });
      assert.deepEqual(res, { ok: false, error: "INVALID_CODE" });
    }
    const res = await request(s, "room:join", { code: "ZZZZ99", name: "X" });
    assert.deepEqual(res, { ok: false, error: "ROOM_NOT_FOUND" });
  });

  it("rejects duplicate usernames (case-insensitive) and invalid names", async () => {
    const host = await ctx.connect();
    const created = await request(host, "room:create", { name: "Sam" });
    const s = await ctx.connect();
    assert.deepEqual(await request(s, "room:join", { code: created.code, name: "  sAM " }), { ok: false, error: "NAME_TAKEN" });
    assert.deepEqual(await request(s, "room:join", { code: created.code, name: "<<>>" }), { ok: false, error: "INVALID_NAME" });
    const ok = await request(s, "room:join", { code: created.code, name: "<b>Sammy</b>" });
    assert.equal(ok.ok, true);
    assert.equal(ok.room.players[1].name, "bSammyb");
  });

  it("only the host can change mode, kick or start; start needs 2 ready players", async () => {
    const host = await ctx.connect();
    const created = await request(host, "room:create", { name: "Host" });
    assert.deepEqual(await request(host, "room:start"), { ok: false, error: "NOT_ENOUGH_PLAYERS" });
    const guest = await ctx.connect();
    const joined = await request(guest, "room:join", { code: created.code, name: "Guest" });
    assert.deepEqual(await request(guest, "room:start"), { ok: false, error: "NOT_HOST" });
    assert.deepEqual(await request(guest, "room:mode", { mode: "chaos" }), { ok: false, error: "NOT_HOST" });
    assert.deepEqual(await request(guest, "room:kick", { playerId: created.playerId }), { ok: false, error: "NOT_HOST" });
    assert.deepEqual(await request(host, "room:mode", { mode: "__proto__" }), { ok: false, error: "INVALID_MODE" });
    assert.deepEqual(await request(host, "room:start"), { ok: false, error: "NOT_READY" });
    assert.equal((await request(host, "room:mode", { mode: "survival" })).ok, true);
    await request(guest, "room:ready", { ready: true });
    assert.equal(ctx.rooms.rooms.get(created.code).mode, "survival");
    assert.equal(ctx.rooms.publicState(ctx.rooms.rooms.get(created.code)).canStart, true);
    assert.equal(joined.ok, true);
  });

  it("host can remove a player, who cannot rejoin with the same seat", async () => {
    const host = await ctx.connect();
    const created = await request(host, "room:create", { name: "Host" });
    const guest = await ctx.connect();
    const joined = await request(guest, "room:join", { code: created.code, name: "Pest" });
    const kicked = waitFor(guest, "room:kicked");
    assert.equal((await request(host, "room:kick", { playerId: joined.playerId })).ok, true);
    await kicked;
    assert.equal(ctx.rooms.rooms.get(created.code).players.size, 1);
    const again = await ctx.connect();
    assert.deepEqual(await request(again, "room:rejoin", { code: created.code, token: joined.token }), { ok: false, error: "KICKED" });
    assert.deepEqual(await request(host, "room:kick", { playerId: created.playerId }), { ok: false, error: "INVALID_PLAYER" });
  });

  it("host disconnecting hands host to the next player after a grace period", async () => {
    const { code, players } = await setupRoom(ctx, 2);
    const [host, p2, p3] = players;
    const migrated = waitFor(p2.socket, "room:host");
    host.socket.disconnect();
    const evt = await migrated;
    assert.equal(evt.hostId, p2.playerId);
    const room = ctx.rooms.rooms.get(code);
    assert.equal(room.hostId, p2.playerId);
    assert.equal((await request(p2.socket, "room:mode", { mode: "chaos" })).ok, true);
    assert.equal(p3.socket.connected, true);
  });

  it("host reconnecting within the grace period keeps host", async () => {
    const { code, players } = await setupRoom(ctx, 1);
    const [host] = players;
    host.socket.disconnect();
    await sleep(50);
    const back = await ctx.connect();
    const res = await request(back, "room:rejoin", { code, token: host.token });
    assert.equal(res.ok, true);
    await sleep(300);
    assert.equal(ctx.rooms.rooms.get(code).hostId, host.playerId);
  });

  it("non-host disconnecting is marked offline, then removed from the lobby", async () => {
    const { code, players } = await setupRoom(ctx, 2);
    const offline = waitFor(players[0].socket, "room:state", (s) => s.players.some((p) => p.id === players[2].playerId && !p.connected));
    players[2].socket.disconnect();
    await offline;
    const removed = waitFor(players[0].socket, "room:state", (s) => s.players.length === 2, 3000);
    await removed;
    assert.equal(ctx.rooms.rooms.get(code).players.size, 2);
  });

  it("rejoining never duplicates a player, and a second tab takes over the seat", async () => {
    const { code, players } = await setupRoom(ctx, 1);
    const guest = players[1];
    const tab2 = await ctx.connect();
    const replaced = waitFor(guest.socket, "room:replaced");
    const res = await request(tab2, "room:rejoin", { code, token: guest.token });
    assert.equal(res.ok, true);
    await replaced;
    assert.equal(res.playerId, guest.playerId);
    assert.equal(ctx.rooms.rooms.get(code).players.size, 2);
    assert.deepEqual(await request(tab2, "room:rejoin", { code, token: "f".repeat(48) }), { ok: false, error: "SESSION_EXPIRED" });
  });

  it("the last player leaving deletes the room", async () => {
    const s = await ctx.connect();
    const created = await request(s, "room:create", { name: "Solo" });
    await request(s, "room:leave");
    assert.equal(ctx.rooms.rooms.has(created.code), false);
  });

  it("malformed payloads are rejected without crashing", async () => {
    const s = await ctx.connect();
    for (const payload of ["string", 42, ["array"], { name: { nested: true } }]) {
      const res = await request(s, "room:create", payload);
      assert.equal(res.ok, false);
    }
    const res = await request(s, "game:answer", { roundId: "x", answer: {} });
    assert.deepEqual(res, { ok: false, error: "NOT_IN_ROOM" });
  });
});

describe("security limits", () => {
  it("rate-limits event floods", async () => {
    const ctx = await startServer();
    try {
      const s = await ctx.connect();
      const results = await Promise.all(Array.from({ length: 60 }, () => request(s, "room:ready", { ready: true })));
      assert.ok(results.some((r) => r.error === "RATE_LIMITED"));
    } finally {
      await ctx.stop();
    }
  });

  it("limits room creation per IP", async () => {
    const ctx = await startServer({ env: { ROOM_CREATES_PER_MINUTE: "3" } });
    try {
      const results = [];
      for (let i = 0; i < 5; i += 1) {
        const s = await ctx.connect();
        results.push(await request(s, "room:create", { name: `H${i}` }));
      }
      assert.deepEqual(results.map((r) => r.ok), [true, true, true, false, false]);
    } finally {
      await ctx.stop();
    }
  });

  it("refuses socket connections from origins not in CORS_ORIGINS", async () => {
    const ctx = await startServer({ env: { CORS_ORIGINS: "https://good.example", CORS_ALLOW_LOCALHOST: "false" } });
    try {
      const attempt = (origin) => new Promise((resolve) => {
        const s = ioClient(ctx.url, { transports: ["polling"], forceNew: true, reconnection: false, extraHeaders: { Origin: origin } });
        s.once("connect", () => { s.disconnect(); resolve("connected"); });
        s.once("connect_error", () => { s.disconnect(); resolve("refused"); });
      });
      assert.equal(await attempt("https://evil.example"), "refused");
      assert.equal(await attempt("https://good.example"), "connected");
      const res = await fetch(`${ctx.url}/health`, { headers: { Origin: "https://good.example" } });
      assert.equal(res.headers.get("access-control-allow-origin"), "https://good.example");
    } finally {
      await ctx.stop();
    }
  });
});
