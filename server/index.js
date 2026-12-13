// Entry point: node server/index.js
import { createGameServer, createLogger } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const log = createLogger(config.logLevel);

if (config.production && config.corsOrigins.length === 0) {
  log("warn", "CORS_ORIGINS is not set: browsers on other origins will be refused. Set it to your Vercel URL.");
}

if (config.unlockSecretEphemeral) {
  log(config.production ? "warn" : "info", "UNLOCK_SECRET is not set (or shorter than 16 chars): solo level unlocks reset whenever the server restarts.");
}

const server = createGameServer({ config, log });
const address = await server.listen();
log("info", `DON'T PRESS THAT! server listening on ${address.address}:${address.port}`, {
  serveStatic: config.serveStatic,
  corsOrigins: config.corsOrigins
});
if (config.serveStatic) log("info", `Open http://localhost:${address.port} to play.`);

let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  log("info", `${signal} received, closing rooms`);
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref();
  await server.close();
  process.exit(0);
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => log("error", "unhandled rejection", { reason: String(reason) }));
