// Constants and input rules shared by client and server. The server re-checks everything.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const NAME_MAX_LENGTH = 16;
export const ROOM_CODE_LENGTH = 6;
// No 0/O or 1/I/L so codes are easy to read aloud.
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;
// Lives now depend on the difficulty (shared/difficulties.js); kept for display fallbacks.
export const START_LIVES = 3;

export const AVATAR_COLORS = ["#ff3038", "#3895ef", "#31d78a", "#f4d14b", "#b06bff", "#ff8a3d", "#2fd6d6", "#ff5fb0"];

// Error codes the server can return, with the message the UI shows for each.
export const ERRORS = {
  INVALID_NAME: "ENTER A NAME (LETTERS OR NUMBERS, MAX 16).",
  INVALID_CODE: "ROOM CODES ARE 6 LETTERS OR NUMBERS.",
  ROOM_NOT_FOUND: "NO ROOM WITH THAT CODE.",
  ROOM_FULL: "THAT ROOM IS FULL (8/8).",
  NAME_TAKEN: "THAT NAME IS ALREADY TAKEN IN THIS ROOM.",
  GAME_IN_PROGRESS: "THAT ROOM IS MID-MATCH. WAIT FOR IT TO FINISH.",
  KICKED: "THE HOST REMOVED YOU FROM THIS ROOM.",
  NOT_HOST: "ONLY THE HOST CAN DO THAT.",
  NOT_ENOUGH_PLAYERS: "YOU NEED AT LEAST 2 CONNECTED PLAYERS.",
  NOT_READY: "WAITING FOR EVERYONE TO READY UP.",
  INVALID_MODE: "UNKNOWN GAME MODE.",
  INVALID_DIFFICULTY: "UNKNOWN DIFFICULTY.",
  LEVEL_LOCKED: "THAT LEVEL IS STILL LOCKED. REACH IT IN A FULL RUN FIRST.",
  NO_SERVER: "CAN'T REACH THE GAME SERVER. CHECK YOUR CONNECTION AND TRY AGAIN.",
  SERVER_NOT_CONFIGURED: "THIS SITE HAS NO GAME SERVER CONFIGURED YET. PLAY IS UNAVAILABLE.",
  INVALID_PLAYER: "THAT PLAYER IS NOT IN THE ROOM.",
  NOT_IN_ROOM: "YOU ARE NOT IN A ROOM.",
  ALREADY_IN_ROOM: "LEAVE YOUR CURRENT ROOM FIRST.",
  SESSION_EXPIRED: "YOUR SEAT IN THAT ROOM HAS EXPIRED.",
  BAD_STATE: "YOU CAN'T DO THAT RIGHT NOW.",
  RATE_LIMITED: "SLOW DOWN. TOO MANY ACTIONS.",
  SERVER_BUSY: "THE SERVER IS FULL RIGHT NOW. TRY AGAIN SOON.",
  ROUND_CLOSED: "TOO LATE. THAT ROUND IS CLOSED.",
  LATE: "TOO LATE. YOUR TIME WAS UP.",
  NOT_STARTED: "THE ROUND HASN'T STARTED YET.",
  DUPLICATE: "ANSWER ALREADY LOCKED IN.",
  ELIMINATED: "YOU'RE SPECTATING THIS ONE.",
  INVALID_ANSWER: "THAT ANSWER WASN'T VALID.",
  BAD_REQUEST: "BAD REQUEST."
};

/**
 * Normalises a display name. Returns the cleaned name, or "" if nothing usable remains.
 * Strips control/markup characters, collapses whitespace and caps the length. The UI also
 * always renders names with textContent, so this is defence in depth rather than escaping.
 */
export function sanitizeName(value) {
  if (typeof value !== "string") return "";
  const cleaned = value
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "")
    .replace(/[<>"'`&\\/{}[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const capped = Array.from(cleaned).slice(0, NAME_MAX_LENGTH).join("").trim();
  return /[\p{L}\p{N}]/u.test(capped) ? capped : "";
}

export function normalizeRoomCode(value) {
  if (typeof value !== "string") return "";
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return ROOM_CODE_PATTERN.test(code) ? code : "";
}

export function initialsOf(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  const chars = parts.length > 1 ? [parts[0], parts[1]].map((p) => Array.from(p)[0]) : Array.from(parts[0] || "?").slice(0, 2);
  return chars.join("").toUpperCase();
}
