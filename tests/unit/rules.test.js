import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { modifiedDeadline, pickModifier } from "../../shared/modifiers.js";
import { initialsOf, normalizeRoomCode, sanitizeName } from "../../shared/protocol.js";
import { seededRng, shuffle } from "../../shared/rng.js";
import { pointsFor, reactionBonus, speedBonus } from "../../shared/scoring.js";
import { rankPlayers } from "../../server/game/ranking.js";
import { KeyedLimiter, TokenBucket } from "../../server/security/rateLimit.js";
import { baseProgress, readUnlocks, writeUnlocks } from "../../server/security/unlock.js";

describe("username sanitising", () => {
  it("trims, collapses whitespace and caps at 16 characters", () => {
    assert.equal(sanitizeName("   Button   Destroyer   "), "Button Destroyer");
    assert.equal(sanitizeName("abcdefghijklmnopqrstuvwxyz"), "abcdefghijklmnop");
  });
  it("strips markup and control characters", () => {
    assert.equal(sanitizeName("<b>hi</b>"), "bhib");
    assert.equal(sanitizeName("Bob\u0000​‮"), "Bob");
  });
  it("rejects empty, symbol-only and non-string names", () => {
    for (const bad of ["", "   ", "!!!", "<>", null, 42, {}, ["x"]]) assert.equal(sanitizeName(bad), "");
  });
  it("keeps unicode letters", () => {
    assert.equal(sanitizeName("Zoë 李"), "Zoë 李");
  });
  it("builds initials", () => {
    assert.equal(initialsOf("Button Destroyer"), "BD");
    assert.equal(initialsOf("ace"), "AC");
  });
});

describe("room codes", () => {
  it("normalises valid codes and rejects invalid ones", () => {
    assert.equal(normalizeRoomCode("abc123"), "ABC123");
    assert.equal(normalizeRoomCode("ab-c1 23"), "ABC123");
    for (const bad of ["ABC12", "ABC1234", "", null, 123456]) assert.equal(normalizeRoomCode(bad), "");
  });
});

describe("scoring", () => {
  it("keeps the original 10-points-per-second speed bonus", () => {
    assert.equal(speedBonus(4000), 40);
    assert.equal(speedBonus(-5), 0);
  });
  it("takes base points from the difficulty, plus speed or reaction bonus", () => {
    assert.equal(pointsFor({ correct: true, base: 100, remainingMs: 0 }), 100);
    assert.equal(pointsFor({ correct: true, base: 250, remainingMs: 1000 }), 260);
    assert.equal(pointsFor({ correct: false, base: 150, remainingMs: 9000 }), 0);
    assert.equal(pointsFor({ correct: true, base: 150, remainingMs: 9000, bonus: 120 }), 270);
  });
  it("reaction bonus decreases monotonically and is bounded", () => {
    assert.equal(reactionBonus(100), 150);
    assert.ok(reactionBonus(250) > reactionBonus(400));
    assert.equal(reactionBonus(2000), 0);
  });
});

describe("chaos modifiers", () => {
  it("short fuse shortens only that player's deadline, never below the minimum window", () => {
    assert.equal(modifiedDeadline({ modifierId: null, startsAt: 1000, durationMs: 10000 }), 11000);
    assert.equal(modifiedDeadline({ modifierId: "mirror", startsAt: 1000, durationMs: 10000 }), 11000);
    assert.equal(modifiedDeadline({ modifierId: "shortfuse", startsAt: 1000, durationMs: 10000 }), 7500);
    // Window opens at 6s: deadline must leave at least 2.5s after that.
    assert.equal(modifiedDeadline({ modifierId: "shortfuse", startsAt: 0, durationMs: 9000, minWindowMs: 6000 }), 8500);
  });
  it("never repeats the same modifier twice in a row", () => {
    const rng = seededRng(3);
    let prev = null;
    for (let i = 0; i < 500; i += 1) {
      const m = pickModifier(rng, prev);
      if (m) assert.notEqual(m, prev);
      prev = m;
    }
  });
});

describe("rankings", () => {
  const base = { lives: 3, alive: true, correct: 0, mistakes: 0, eliminatedRound: null, left: false };
  it("classic: score, then accuracy; ties share a rank", () => {
    const { rankings, winnerIds } = rankPlayers("classic", [
      { ...base, id: "a", name: "A", score: 500, correct: 4 },
      { ...base, id: "b", name: "B", score: 900, correct: 6 },
      { ...base, id: "c", name: "C", score: 500, correct: 4 }
    ]);
    assert.deepEqual(rankings.map((r) => [r.id, r.rank]), [["b", 1], ["a", 2], ["c", 2]]);
    assert.deepEqual(winnerIds, ["b"]);
  });
  it("survival: last survivor beats a higher scorer who was eliminated", () => {
    const { rankings, winnerIds } = rankPlayers("survival", [
      { ...base, id: "a", name: "A", score: 2000, alive: false, lives: 0, eliminatedRound: 9 },
      { ...base, id: "b", name: "B", score: 300, lives: 1 },
      { ...base, id: "c", name: "C", score: 900, alive: false, lives: 0, eliminatedRound: 4 }
    ]);
    assert.deepEqual(rankings.map((r) => r.id), ["b", "a", "c"]);
    assert.deepEqual(winnerIds, ["b"]);
  });
  it("players who left are ranked last and never win", () => {
    const { rankings, winnerIds } = rankPlayers("classic", [
      { ...base, id: "a", name: "A", score: 9000, left: true },
      { ...base, id: "b", name: "B", score: 10 }
    ]);
    assert.equal(rankings[1].id, "a");
    assert.deepEqual(winnerIds, ["b"]);
  });
});

describe("rate limiting", () => {
  it("token bucket refills over time", () => {
    let t = 0;
    const bucket = new TokenBucket({ capacity: 3, refillPerSecond: 1, now: () => t });
    assert.ok(bucket.take() && bucket.take() && bucket.take());
    assert.equal(bucket.take(), false);
    t += 1000;
    assert.equal(bucket.take(), true);
  });
  it("keyed limiter isolates keys", () => {
    const limiter = new KeyedLimiter({ capacity: 1, refillPerSecond: 0.001 });
    assert.ok(limiter.take("a"));
    assert.equal(limiter.take("a"), false);
    assert.ok(limiter.take("b"));
  });
});

describe("rng", () => {
  it("shuffle keeps every element", () => {
    const out = shuffle(seededRng(5), [1, 2, 3, 4, 5]);
    assert.deepEqual([...out].sort(), [1, 2, 3, 4, 5]);
  });
});

describe("solo unlock tokens", () => {
  const secret = "test-secret-0123456789";
  it("round-trips progress and clamps it to each difficulty's level count", () => {
    const token = writeUnlocks(secret, { easy: 4, avg: 99, mentalist: 0 });
    assert.deepEqual(readUnlocks(secret, token), { easy: 4, avg: 12, mentalist: 1 });
  });
  it("rejects forged, edited or foreign tokens", () => {
    const token = writeUnlocks(secret, { easy: 3 });
    const [body, mac] = token.split(".");
    const forgedBody = Buffer.from(JSON.stringify({ v: 1, p: { easy: 10, avg: 12, mentalist: 15 } })).toString("base64url");
    for (const bad of [`${forgedBody}.${mac}`, `${body}.AAAA`, writeUnlocks("other-secret-xxxxxxxx", { easy: 10 }), "", null, 42, "x".repeat(600)]) {
      assert.deepEqual(readUnlocks(secret, bad), baseProgress());
    }
  });
});

describe("frontend server URL", () => {
  // js/config.js reads window at import time, so give it a minimal one first.
  const load = async () => {
    globalThis.window ??= { location: new URL("http://localhost:3001/"), DPT_ENV: {} };
    return import("../../js/config.js");
  };
  const at = (href) => new URL(href);

  it("flags a deployed page built without DPT_SERVER_URL", async () => {
    const { isServerUrlMissing } = await load();
    assert.equal(isServerUrlMissing(at("https://dontouch.vercel.app/"), { SERVER_URL: "" }), true);
  });

  it("is fine when configured, served by the game server, or on localhost", async () => {
    const { isServerUrlMissing, resolveServerUrl } = await load();
    assert.equal(isServerUrlMissing(at("https://x.vercel.app/"), { SERVER_URL: "https://s.onrender.com" }), false);
    assert.equal(isServerUrlMissing(at("https://s.onrender.com/"), { SAME_ORIGIN: true }), false);
    assert.equal(isServerUrlMissing(at("http://localhost:8000/"), {}), false);
    assert.equal(resolveServerUrl(at("https://x.vercel.app/"), { SERVER_URL: "https://s.onrender.com/" }), "https://s.onrender.com");
  });
});
