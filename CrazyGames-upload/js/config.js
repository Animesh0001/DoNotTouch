// Resolves the multiplayer server URL for the current environment.
const DEV_SERVER_PORT = "3001";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function resolveServerUrl(loc = window.location, env = window.DPT_ENV || {}) {
  const configured = String(env.SERVER_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  // Served by the game server itself (npm start / npm run dev).
  if (env.SAME_ORIGIN) return loc.origin;
  // Local dev with a separate static server (e.g. python -m http.server 8000).
  if (LOCAL_HOSTS.has(loc.hostname) && loc.port !== DEV_SERVER_PORT) return `${loc.protocol}//${loc.hostname}:${DEV_SERVER_PORT}`;
  return loc.origin;
}

// True when the page is hosted somewhere other than the game server (e.g. Vercel) but the
// build was made without DPT_SERVER_URL. The page's own origin has no Socket.IO server then,
// so connecting can never work; the UI reports this instead of a generic "unreachable".
export function isServerUrlMissing(loc = window.location, env = window.DPT_ENV || {}) {
  if (String(env.SERVER_URL || "").trim() || env.SAME_ORIGIN) return false;
  return !LOCAL_HOSTS.has(loc.hostname);
}

export const SERVER_URL = resolveServerUrl();
export const SERVER_URL_MISSING = isServerUrlMissing();
