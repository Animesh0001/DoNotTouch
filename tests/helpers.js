// Test helpers: spin up a real server on a random port and drive it with socket.io-client.
import { io as ioClient } from "socket.io-client";
import { createGameServer } from "../server/app.js";
import { loadConfig } from "../server/config.js";

export const FAST_TIMINGS = { countdownMs: 40, introMs: 30, introLongMs: 30, chaosIntroMs: 30, revealMs: 40, latencyGraceMs: 150 };

export async function startServer({ env = {}, gameOptions = {} } = {}) {
  const config = loadConfig({
    NODE_ENV: "test",
    SERVE_STATIC: "false",
    LOBBY_GRACE_MS: "400",
    HOST_GRACE_MS: "200",
    EMPTY_ROOM_TTL_MS: "800",
    MAX_CONNECTIONS_PER_IP: "100",
    ROOM_CREATES_PER_MINUTE: "100",
    ...env
  });
  const server = createGameServer({ config, gameOptions: { timings: FAST_TIMINGS, ...gameOptions }, log: () => {} });
  const address = await server.listen(0, "127.0.0.1");
  const url = `http://127.0.0.1:${address.port}`;
  const clients = new Set();

  const connect = () => new Promise((resolve, reject) => {
    const socket = ioClient(url, { transports: ["websocket"], forceNew: true, reconnection: false });
    socket.on("time:probe", (data, ack) => ack?.());
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
    clients.add(socket);
  });

  const stop = async () => {
    for (const c of clients) c.disconnect();
    await server.close();
  };
  return { server, url, connect, stop, rooms: server.rooms };
}

export function request(socket, event, data = {}) {
  return new Promise((resolve, reject) => {
    socket.timeout(3000).emit(event, data, (error, res) => (error ? reject(error) : resolve(res)));
  });
}

export function waitFor(socket, event, predicate = () => true, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    function handler(data) {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    }
    socket.on(event, handler);
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Creates a room with a host plus `guests` more players, all ready. */
export async function setupRoom(ctx, guests = 1, { mode = "classic" } = {}) {
  const host = await ctx.connect();
  const created = await request(host, "room:create", { name: "Host" });
  const players = [{ socket: host, ...created, name: "Host" }];
  for (let i = 0; i < guests; i += 1) {
    const s = await ctx.connect();
    const joined = await request(s, "room:join", { code: created.code, name: `Player${i + 2}` });
    if (!joined.ok) throw new Error(`join failed: ${joined.error}`);
    await request(s, "room:ready", { ready: true });
    players.push({ socket: s, ...joined, name: `Player${i + 2}` });
  }
  if (mode !== "classic") await request(host, "room:mode", { mode });
  return { code: created.code, players, host: players[0] };
}

/**
 * Builds a correct (or deliberately wrong) answer from the challenge's own solver and
 * candidate list, reading the server's answer key. Tests only: real clients never see keys.
 * Returns answer:null when the right move is to do nothing (restraint rounds).
 */
export function answerFor(rooms, code, { wrong = false } = {}) {
  const round = rooms.rooms.get(code).game.round;
  const { key, spec, challenge } = round.generated;
  const c = { key, spec };
  const judge = (x) => challenge.validate({ ...c, submission: x.submission, elapsedMs: x.atMs, clientElapsedMs: x.atMs, latencyMs: 40 });
  const pick = wrong
    ? challenge.candidates(c).find((x) => { const v = judge(x); return v.valid && !v.correct; })
    : challenge.solve(c);
  if (!pick) return { answer: null, waitUntil: round.startsAt, roundId: round.id };
  const waitUntil = round.startsAt + pick.atMs + 20;
  return { answer: pick.submission, waitUntil, roundId: round.id, clientElapsedMs: pick.atMs + 30 };
}

/** Creates a room with a host plus `guests` players, sets mode/difficulty, all ready. */
export async function setupMatch(ctx, guests, { mode = "classic", difficulty = "easy" } = {}) {
  const room = await setupRoom(ctx, guests, { mode });
  if (difficulty !== "easy") {
    const res = await request(room.host.socket, "room:difficulty", { difficulty });
    if (!res.ok) throw new Error(`difficulty failed: ${res.error}`);
  }
  return room;
}
