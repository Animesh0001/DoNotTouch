// Server configuration, read from environment variables (see .env.example).
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Load a local .env in development (Node >= 20.12). Real deployments set env vars directly.
const envFile = path.join(ROOT_DIR, ".env");
if (existsSync(envFile) && typeof process.loadEnvFile === "function") {
  try { process.loadEnvFile(envFile); } catch { /* ignore malformed .env */ }
}

const int = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
};
const bool = (value, fallback) => (value === undefined || value === "" ? fallback : /^(1|true|yes|on)$/i.test(value));
const list = (value) => (value || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  return {
    production,
    port: int(env.PORT, 3001),
    host: env.HOST || "0.0.0.0",
    // Comma-separated list of allowed browser origins, e.g. https://dont-press-that.vercel.app
    corsOrigins: list(env.CORS_ORIGINS),
    // In development any localhost origin is allowed unless CORS_ORIGINS is set.
    allowLocalhost: bool(env.CORS_ALLOW_LOCALHOST, !production),
    // Render/most hosts sit behind one proxy; needed to see real client IPs for rate limits.
    trustProxy: bool(env.TRUST_PROXY, production),
    // Serve the static frontend from this server (handy locally; Vercel serves it in prod).
    serveStatic: bool(env.SERVE_STATIC, !production),
    maxRooms: int(env.MAX_ROOMS, 500),
    maxConnectionsPerIp: int(env.MAX_CONNECTIONS_PER_IP, 24),
    roomCreatesPerMinute: int(env.ROOM_CREATES_PER_MINUTE, 10),
    lobbyGraceMs: int(env.LOBBY_GRACE_MS, 30_000),
    hostGraceMs: int(env.HOST_GRACE_MS, 10_000),
    emptyRoomTtlMs: int(env.EMPTY_ROOM_TTL_MS, 120_000),
    soloStartsPerMinute: int(env.SOLO_STARTS_PER_MINUTE, 30),
    // Signs solo level-unlock tokens. Without it a random key is used, so unlocks stop being
    // recognised whenever the server restarts (players then start from level 1 again).
    unlockSecret: env.UNLOCK_SECRET && env.UNLOCK_SECRET.length >= 16 ? env.UNLOCK_SECRET : randomBytes(32).toString("hex"),
    unlockSecretEphemeral: !(env.UNLOCK_SECRET && env.UNLOCK_SECRET.length >= 16),
    logLevel: env.LOG_LEVEL || (production ? "info" : "debug")
  };
}
