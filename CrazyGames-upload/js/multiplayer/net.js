// Socket.IO connection, request/ack helper and server clock synchronisation.
// The Socket.IO client script is loaded from the game server itself, so client and server
// versions always match and nothing loads until the player opens multiplayer.
import { SERVER_URL } from "../config.js";

const CONNECT_TIMEOUT_MS = 70_000; // free-tier hosts can take ~1 minute to wake up
const FORWARDED = [
  "room:state", "room:host", "room:kicked", "room:closed", "room:replaced",
  "game:start", "game:round", "game:submitted", "game:reveal", "game:over", "solo:unlock"
];

let socket = null;
let scriptPromise = null;
let connectPromise = null;
let offsetMs = 0;
let status = "idle"; // idle | connecting | online | reconnecting | offline
const handlers = new Map();

function emitLocal(event, data) {
  for (const fn of handlers.get(event) || []) {
    try { fn(data); } catch (error) { console.error(`[net] ${event} handler failed`, error); }
  }
}

function setStatus(next, detail) {
  status = next;
  emitLocal("status", { status: next, detail });
}

export function on(event, fn) {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event).add(fn);
  return () => handlers.get(event)?.delete(fn);
}

export const getStatus = () => status;
export const isConnected = () => Boolean(socket?.connected);
/** Current time on the server's clock (ms since epoch). */
export const clock = () => Date.now() + offsetMs;

function loadClientScript() {
  if (window.io) return Promise.resolve(window.io);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${SERVER_URL}/socket.io/socket.io.min.js`;
    script.async = true;
    const timer = setTimeout(() => fail(new Error("timeout")), CONNECT_TIMEOUT_MS);
    function fail(error) {
      clearTimeout(timer);
      script.remove();
      scriptPromise = null;
      reject(error);
    }
    script.onload = () => {
      clearTimeout(timer);
      if (window.io) resolve(window.io);
      else fail(new Error("socket.io client missing"));
    };
    script.onerror = () => fail(new Error("unreachable"));
    document.head.append(script);
  });
  return scriptPromise;
}

/** Estimates the server clock offset from several ping round trips (lowest RTT wins). */
async function syncClock() {
  let best = null;
  for (let i = 0; i < 5; i += 1) {
    const t0 = Date.now();
    const res = await request("time:ping", {}, 3000).catch(() => null);
    const t1 = Date.now();
    if (!res?.ok || !Number.isFinite(res.serverNow)) continue;
    const rtt = t1 - t0;
    if (!best || rtt < best.rtt) best = { rtt, offset: res.serverNow + rtt / 2 - t1 };
  }
  if (best) offsetMs = best.offset;
  return best;
}

/** Connects (once) and resolves when the socket is online with a synced clock. */
export function connect() {
  if (socket?.connected) return Promise.resolve();
  if (connectPromise) return connectPromise;
  setStatus("connecting");
  connectPromise = (async () => {
    const io = await loadClientScript();
    if (!socket) {
      socket = io(SERVER_URL, {
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionDelay: 700,
        reconnectionDelayMax: 4000,
        timeout: 20_000
      });
      socket.on("connect", async () => {
        await syncClock();
        setStatus("online");
        emitLocal("connected", {});
      });
      socket.on("disconnect", (reason) => {
        setStatus(reason === "io client disconnect" ? "idle" : "reconnecting", reason);
      });
      socket.on("connect_error", (error) => {
        if (status !== "online") setStatus(status === "connecting" ? "connecting" : "reconnecting", error?.message);
      });
      socket.io.on("reconnect_failed", () => setStatus("offline"));
      socket.on("time:probe", (data, ack) => { if (typeof ack === "function") ack(); });
      for (const event of FORWARDED) socket.on(event, (data) => emitLocal(event, data));
    } else {
      socket.connect();
    }
    await new Promise((resolve, reject) => {
      if (socket.connected && status === "online") return resolve();
      const timer = setTimeout(() => { off(); reject(new Error("timeout")); }, CONNECT_TIMEOUT_MS);
      const off = on("connected", () => { clearTimeout(timer); off(); resolve(); });
    });
  })().finally(() => { connectPromise = null; });
  connectPromise.catch(() => setStatus("offline"));
  return connectPromise;
}

/** Emits an event and resolves with the server's ack, or { ok:false, error } on failure. */
export function request(event, data = {}, timeoutMs = 8000) {
  if (!socket?.connected) return Promise.resolve({ ok: false, error: "OFFLINE" });
  return new Promise((resolve) => {
    socket.timeout(timeoutMs).emit(event, data, (error, res) => {
      if (error) resolve({ ok: false, error: "TIMEOUT" });
      else resolve(res && typeof res === "object" ? res : { ok: false, error: "BAD_REQUEST" });
    });
  });
}

export function disconnect() {
  socket?.disconnect();
  setStatus("idle");
}
