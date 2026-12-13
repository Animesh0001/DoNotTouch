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
 * Builds a correct (or deliberately wrong) answer by reading the server's own answer key.
 * Tests only: real clients never see keys.
 */
export function answerFor(rooms, code, { wrong = false } = {}) {
  const game = rooms.rooms.get(code).game;
  const round = game.round;
  const { key, spec, challenge } = round.generated;
  const type = challenge.type;
  let answer;
  let waitUntil = round.startsAt;
  if (type === "choice" || type === "opposite") {
    const ids = spec.buttons.map((b) => b.id);
    const good = type === "opposite" ? [key.answer] : key.correct;
    const bad = ids.filter((id) => !good.includes(id));
    if (!good.length && !wrong) return { answer: null, waitUntil }; // restraint test: do nothing
    answer = { choice: wrong ? bad[0] : good[0] };
  } else if (type === "signal") {
    answer = { press: true };
    if (!wrong) waitUntil = round.startsAt + key.signalAt + 20;
  } else if (type === "alerts") {
    answer = { signal: wrong ? key.fakeIds[0] : key.genuineId };
    if (!wrong) waitUntil = round.startsAt + key.genuineAt + 20;
    else waitUntil = round.startsAt + spec.signals.find((s) => s.id === key.fakeIds[0]).at + 5;
  } else if (type === "sequence") {
    const seq = [...key.expected];
    if (wrong) seq[0] = spec.colors.find((c) => c !== seq[0]);
    waitUntil = round.startsAt + key.inputAt + 20;
    answer = { sequence: seq, firstInputMs: key.inputAt + 30 };
  }
  return { answer, waitUntil, roundId: round.id, clientElapsedMs: Math.max(0, waitUntil - round.startsAt + 10) };
}
