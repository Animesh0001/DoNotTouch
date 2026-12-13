// Solo level unlocks. There are no accounts, so progress lives in the player's browser as a
// token the SERVER signs (HMAC-SHA256). The client cannot forge or edit it: a solo run that
// starts above level 1 must present a valid token whose unlocked level covers it.
import { createHmac, timingSafeEqual } from "node:crypto";
import { DIFFICULTIES, isDifficulty } from "../../shared/difficulties.js";

const VERSION = 1;
const MAX_TOKEN_LENGTH = 512;

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const sign = (secret, body) => createHmac("sha256", secret).update(body).digest();

/** Empty progress: level 1 of every difficulty is open. */
export function baseProgress() {
  return Object.fromEntries(Object.keys(DIFFICULTIES).map((id) => [id, 1]));
}

/** Highest unlocked level per difficulty from a token; invalid tokens give base progress. */
export function readUnlocks(secret, token) {
  const progress = baseProgress();
  if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return progress;
  const [body, mac] = token.split(".");
  if (!body || !mac) return progress;
  const expected = sign(secret, body);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return progress;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (data?.v !== VERSION || typeof data.p !== "object" || !data.p) return progress;
    for (const [id, n] of Object.entries(data.p)) {
      if (isDifficulty(id) && Number.isInteger(n)) progress[id] = Math.max(1, Math.min(DIFFICULTIES[id].levels, n));
    }
  } catch {
    return baseProgress();
  }
  return progress;
}

export function writeUnlocks(secret, progress) {
  const p = {};
  for (const id of Object.keys(DIFFICULTIES)) p[id] = Math.max(1, Math.min(DIFFICULTIES[id].levels, Math.floor(progress[id] || 1)));
  const body = b64(JSON.stringify({ v: VERSION, p }));
  return `${body}.${b64(sign(secret, body))}`;
}
