// Socket.IO event wiring: per-connection rate limiting, payload shape checks, latency
// probing and routing to the RoomManager.
import { ConnectionCounter, KeyedLimiter, TokenBucket } from "./security/rateLimit.js";

const LATENCY_PROBE_MS = 5000;

export function clientIp(socket, trustProxy) {
  if (trustProxy) {
    const fwd = socket.handshake.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd) return fwd.split(",")[0].trim();
  }
  return socket.handshake.address || "unknown";
}

export function attachSocketHandlers(io, { rooms, config, log }) {
  const connections = new ConnectionCounter(config.maxConnectionsPerIp);
  const roomCreates = new KeyedLimiter({ capacity: config.roomCreatesPerMinute, refillPerSecond: config.roomCreatesPerMinute / 60 });
  const soloStarts = new KeyedLimiter({ capacity: config.soloStartsPerMinute, refillPerSecond: config.soloStartsPerMinute / 60 });

  // Reject connections from an IP that already holds too many sockets.
  io.use((socket, next) => {
    const ip = clientIp(socket, config.trustProxy);
    if (!connections.acquire(ip)) {
      log("warn", "connection limit hit", { ip });
      return next(new Error("RATE_LIMITED"));
    }
    socket.data.ip = ip;
    socket.data.latencyMs = 150;
    socket.once("disconnect", () => connections.release(ip));
    next();
  });

  io.on("connection", (socket) => {
    const bucket = new TokenBucket({ capacity: 25, refillPerSecond: 12 });
    let strikes = 0;

    /** Registers an event with rate limiting, shape checks and a guaranteed ack. */
    const on = (event, handler, { cost = 1 } = {}) => {
      socket.on(event, (data, ack) => {
        const reply = typeof ack === "function" ? ack : () => {};
        if (!bucket.take(cost)) {
          strikes += 1;
          if (strikes > 40) {
            log("warn", "disconnecting abusive socket", { ip: socket.data.ip });
            socket.disconnect(true);
          }
          return reply({ ok: false, error: "RATE_LIMITED" });
        }
        const payload = data === undefined || data === null ? {} : data;
        if (typeof payload !== "object" || Array.isArray(payload)) return reply({ ok: false, error: "BAD_REQUEST" });
        try {
          reply(handler(payload) ?? { ok: true });
        } catch (error) {
          log("error", `handler ${event} failed`, { message: error.message });
          reply({ ok: false, error: "BAD_REQUEST" });
        }
      });
    };

    on("time:ping", () => ({ ok: true, serverNow: Date.now() }), { cost: 0.25 });
    on("room:create", (d) => {
      if (!roomCreates.take(socket.data.ip)) return { ok: false, error: "RATE_LIMITED" };
      return rooms.create(socket, d);
    }, { cost: 3 });
    on("room:join", (d) => rooms.join(socket, d), { cost: 2 });
    on("room:rejoin", (d) => rooms.rejoin(socket, d), { cost: 2 });
    on("room:leave", () => rooms.leave(socket));
    on("room:ready", (d) => rooms.setReady(socket, d));
    on("room:mode", (d) => rooms.setMode(socket, d));
    on("room:difficulty", (d) => rooms.setDifficulty(socket, d));
    on("solo:start", (d) => {
      if (!soloStarts.take(socket.data.ip)) return { ok: false, error: "RATE_LIMITED" };
      return rooms.soloStart(socket, d);
    }, { cost: 2 });
    on("room:kick", (d) => rooms.kick(socket, d));
    on("room:start", () => rooms.start(socket), { cost: 2 });
    on("game:answer", (d) => rooms.answer(socket, d));

    // Measure round-trip latency; used to credit network delay in reaction scoring.
    const probe = setInterval(() => {
      const sent = Date.now();
      socket.timeout(3000).emit("time:probe", {}, (error) => {
        if (!error) socket.data.latencyMs = Math.round((Date.now() - sent) / 2);
      });
    }, LATENCY_PROBE_MS);

    socket.on("disconnect", (reason) => {
      clearInterval(probe);
      rooms.disconnect(socket);
      log("debug", "socket disconnected", { reason });
    });
  });
}
