// Builds the HTTP + Socket.IO server. index.js runs it; tests create their own instances.
import { createServer } from "node:http";
import path from "node:path";
import express from "express";
import { Server } from "socket.io";
import { loadConfig, ROOT_DIR } from "./config.js";
import { RoomManager } from "./rooms/RoomManager.js";
import { attachSocketHandlers } from "./socket.js";

const LEVELS = ["debug", "info", "warn", "error"];
const VERSION = "0.2.0";

export function createLogger(minLevel = "info") {
  const min = LEVELS.indexOf(minLevel);
  return (level, message, extra) => {
    if (LEVELS.indexOf(level) < min) return;
    const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}${extra ? ` ${JSON.stringify(extra)}` : ""}`;
    (level === "error" || level === "warn" ? console.error : console.log)(line);
  };
}

/** Origin check shared by Express (health endpoint) and Socket.IO. */
export function makeOriginCheck(config) {
  const allowed = new Set(config.corsOrigins);
  const localhost = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
  return (origin) => {
    if (!origin) return true; // same-origin requests and non-browser clients
    const clean = origin.replace(/\/$/, "");
    if (allowed.has(clean)) return true;
    return config.allowLocalhost && localhost.test(clean);
  };
}

export function createGameServer({ config = loadConfig(), gameOptions = {}, log = createLogger(config.logLevel) } = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy) app.set("trust proxy", 1);
  const originAllowed = makeOriginCheck(config);

  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "SAMEORIGIN",
      "Cross-Origin-Opener-Policy": "same-origin"
    });
    const origin = req.headers.origin;
    if (origin && originAllowed(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
    }
    next();
  });

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => cb(null, originAllowed(origin)),
      methods: ["GET", "POST"]
    },
    // CORS headers alone only stop browsers from reading responses; this refuses the
    // handshake outright for disallowed origins (polling and websocket alike).
    allowRequest: (req, cb) => cb(null, originAllowed(req.headers.origin)),
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000
  });

  const rooms = new RoomManager({ io, config, gameOptions, log });
  attachSocketHandlers(io, { rooms, config, log });

  const startedAt = Date.now();
  const health = (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ status: "ok", version: VERSION, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), ...rooms.stats() });
  };
  app.get("/health", health);
  app.get("/healthz", health);

  if (config.serveStatic) {
    // Local development convenience: serve the frontend from the same origin.
    // Only the public folders are exposed, never server code or config.
    // The page is on this server's origin, so tell the client to connect right here.
    app.get("/js/env.js", (req, res) => {
      res.type("application/javascript").set("Cache-Control", "no-store");
      res.send('window.DPT_ENV = Object.freeze({ SERVER_URL: "", SAME_ORIGIN: true });\n');
    });
    for (const dir of ["css", "js", "shared", "assets"]) {
      app.use(`/${dir}`, express.static(path.join(ROOT_DIR, dir), { fallthrough: false, dotfiles: "deny" }));
    }
    app.get("/", (req, res) => res.sendFile(path.join(ROOT_DIR, "index.html")));
  } else {
    app.get("/", (req, res) => res.type("text/plain").send("DON'T PRESS THAT! game server. See /health."));
  }

  app.use((req, res) => res.status(404).json({ error: "not_found" }));
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error?.status === 404 || error?.statusCode === 404) return res.status(404).json({ error: "not_found" });
    log("error", "http error", { message: error?.message });
    res.status(500).json({ error: "internal_error" });
  });

  const listen = (port = config.port, host = config.host) => new Promise((resolve) => {
    httpServer.listen(port, host, () => resolve(httpServer.address()));
  });

  const close = () => new Promise((resolve) => {
    rooms.shutdown();
    io.close(() => resolve());
  });

  return { app, io, httpServer, rooms, config, listen, close };
}
