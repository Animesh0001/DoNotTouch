// End-to-end tests in a real browser (installed Google Chrome via playwright-core).
// Starts the game server in-process (serving the frontend too) and drives the real UI.
//
// The driver below plays like a perfect (or deliberately wrong) human: it reads the answer
// key from the in-process server — test-only access real clients never have — and then
// clicks the rendered controls (by data-id) at the right moment. That exercises every
// challenge renderer, the server validation and the screens together.
//
// Audio fixtures: the menu and TOUGH LUCK MP3s are not bundled (see AUDIO_LICENSES.md), so the music
// scenarios serve generated silent WAVs for those URLs, clearly test fixtures. EASY and
// MENTALIST scenarios load the real bundled MP3 files.
//
// Run: npm run test:e2e [filter]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createGameServer } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, "../../test-results");
mkdirSync(OUT, { recursive: true });
const only = process.argv[2] || "";

const results = [];
async function scenario(name, fn) {
  if (only && !name.toLowerCase().includes(only.toLowerCase())) return;
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`✔ ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error });
    console.log(`✖ ${name}\n   ${error.stack?.split("\n").slice(0, 4).join("\n   ")}`);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

// ---------- servers ----------
// SOLO server: full level sets. MP server: the first five levels of each difficulty.
const FAST = { countdownMs: 1200, introMs: 600, introLongMs: 1000, chaosIntroMs: 1100, revealMs: 900, latencyGraceMs: 350 };
const baseEnv = { NODE_ENV: "test", SERVE_STATIC: "true", PORT: "0", MAX_CONNECTIONS_PER_IP: "300", ROOM_CREATES_PER_MINUTE: "300", SOLO_STARTS_PER_MINUTE: "300", LOBBY_GRACE_MS: "20000", HOST_GRACE_MS: "2500", UNLOCK_SECRET: "e2e-unlock-secret-123" };
const soloServer = createGameServer({ config: loadConfig(baseEnv), log: () => {}, gameOptions: { timings: FAST } });
const mpServer = createGameServer({ config: loadConfig(baseEnv), log: () => {}, gameOptions: { timings: FAST, levels: [1, 2, 3, 4, 5] } });
const SOLO = `http://localhost:${(await soloServer.listen(0, "127.0.0.1")).port}`;
const MP = `http://localhost:${(await mpServer.listen(0, "127.0.0.1")).port}`;
const serverFor = (base) => (base === SOLO ? soloServer : mpServer);

const browser = await chromium.launch({ channel: "chrome", headless: true });

/** Generated silent WAV: a TEST FIXTURE standing in for the missing menu MP3s. */
function silentWav(seconds = 30, rate = 8000) {
  const n = seconds * rate;
  const buf = Buffer.alloc(44 + n);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34); buf.write("data", 36); buf.writeUInt32LE(n, 40);
  buf.fill(128, 44);
  return buf;
}
const WAV = silentWav();

async function newPage({ base = SOLO, viewport = { width: 1280, height: 860 }, menuFixture = false, reducedMotion = "no-preference", storage = null, touch = false } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion, hasTouch: touch, isMobile: touch });
  await context.addInitScript(() => {
    const A = window.Audio;
    window.__audioCount = 0;
    window.__audios = [];
    window.Audio = function (...args) {
      window.__audioCount += 1;
      const el = new A(...args);
      window.__audios.push(el);
      window.__lastAudio = el;
      return el;
    };
    window.Audio.prototype = A.prototype;
  });
  if (storage) await context.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  if (menuFixture) {
    await context.route("**/assets/audio/menu/*.mp3", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: WAV }));
    await context.route("**/assets/audio/difficulty/avg/*.mp3", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: WAV }));
  }
  const page = await context.newPage();
  page.base = base;
  page.consoleErrors = [];
  page.on("console", (msg) => { if (msg.type() === "error") page.consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => page.consoleErrors.push(String(err)));
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  return page;
}

const active = (page) => page.evaluate(() => document.querySelector(".screen.active")?.id);
async function waitScreen(page, id, timeout = 30000) {
  await page.waitForFunction((target) => document.querySelector(".screen.active")?.id === target, id, { timeout });
}
async function noErrors(page, label) {
  // Missing menu MP3s legitimately 404 (documented); anything else is a failure.
  const all = page.consoleErrors.filter((e) => !/favicon|404|ERR_FILE_NOT_FOUND|Failed to load resource/.test(e));
  assert(all.length === 0, `${label}: page errors: ${all.join(" | ")}`);
}
async function noHorizontalOverflow(page, label) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw <= iw + 1, `${label}: horizontal overflow (${sw}px > ${iw}px)`);
}

// ---------- driver ----------

/**
 * Plays every round for the player in `page`. `wrong(level)` decides deliberate mistakes.
 * Returns { stop, log }.
 */
function drive(page, { wrong = () => false } = {}) {
  const rooms = serverFor(page.base).rooms;
  const log = [];
  let handled = null;
  let stopped = false;
  const loop = async () => {
    while (!stopped) {
      try {
        await step();
      } catch (error) {
        if (!stopped && !/closed|Target page/.test(String(error))) log.push(`driver error: ${error.message.split("\n")[0]}`);
      }
      await new Promise((r) => setTimeout(r, 60));
    }
  };
  async function step() {
    const session = await page.evaluate(() => { try { return JSON.parse(sessionStorage.getItem("dpt-session") || "null"); } catch { return null; } });
    if (!session) return;
    const room = rooms.rooms.get(session.code);
    const player = room && [...room.players.values()].find((p) => p.token === session.token);
    const r = room?.game?.round;
    if (!player || !r || r.closed || handled === r.id || !r.participants.has(player.id)) return;
    handled = r.id;
    const { challenge, key, spec } = r.generated;
    const ctx = { key, spec };
    const judge = (x) => challenge.validate({ ...ctx, submission: x.submission, elapsedMs: x.atMs, clientElapsedMs: x.atMs, latencyMs: 40 });
    const makeWrong = wrong(r.level);
    const pick = makeWrong ? challenge.candidates(ctx).find((x) => { const v = judge(x); return v.valid && !v.correct; }) : challenge.solve(ctx);
    log.push(`${r.level.id} ${r.level.text.type} → ${pick ? (makeWrong ? "wrong" : "right") : "hands off"}`);
    if (!pick) return;
    const at = r.startsAt + pick.atMs + (makeWrong ? 0 : 180);
    while (Date.now() < at && !stopped) await new Promise((res) => setTimeout(res, 20));
    await act(page, pick.submission, r);
  }
  async function act(p, sub, r) {
    const clickWhenEnabled = async (selector) => {
      await p.waitForSelector(`#actionArea ${selector}:not([disabled])`, { timeout: 6000 });
      await p.click(`#actionArea ${selector}`, { timeout: 3000 });
    };
    if (sub.choice) return clickWhenEnabled(`button[data-id="${sub.choice}"]`);
    if (sub.press) return clickWhenEnabled(`button[data-id="signal"]`);
    if (sub.signal) return clickWhenEnabled(`button[data-id="${sub.signal}"]`);
    if (sub.answers) {
      for (const a of sub.answers) {
        await clickWhenEnabled(`button[data-answer="${a ? "yes" : "no"}"]`);
        await p.waitForTimeout(90);
      }
      return;
    }
    if (sub.sequence) {
      for (const c of sub.sequence) {
        if (r.closed) break;
        await clickWhenEnabled(`button[data-color="${c}"]`);
        await p.waitForTimeout(110);
      }
    }
  }
  loop();
  return { stop: () => { stopped = true; }, log };
}

async function startSoloRun(page, difficulty) {
  await page.click("#soloStart");
  await waitScreen(page, "difficultyScreen");
  await page.click(`.difficulty-card[data-difficulty="${difficulty}"]`);
  await page.click("#difficultyStart");
  await waitScreen(page, "gameScreen");
}

// ---------- difficulty select + solo ----------

await scenario("difficulty select: three cards with the configured stats; locked levels disabled", async () => {
  const page = await newPage();
  await page.click("#soloStart");
  await waitScreen(page, "difficultyScreen");
  const cards = await page.$$eval(".difficulty-card", (els) => els.map((e) => ({ id: e.dataset.difficulty, text: e.innerText.replace(/\s+/g, " ") })));
  assert(cards.length === 3, "three difficulty cards");
  const expect = { easy: ["EASY AS FUCK", "10", "3", "15S"], avg: ["TOUGH LUCK", "12", "3", "12S"], mentalist: ["MENTALIST", "15", "2", "15S"] };
  for (const c of cards) for (const bit of expect[c.id]) assert(c.text.includes(bit), `${c.id} card shows ${bit}: ${c.text}`);
  await page.click('.difficulty-card[data-difficulty="mentalist"]');
  assert((await page.getAttribute('.difficulty-card[data-difficulty="mentalist"]', "aria-checked")) === "true", "selection");
  const chips = await page.$$eval("#levelGrid .level-chip", (els) => els.map((e) => e.disabled));
  assert(chips.length === 15 && chips[0] === false && chips.slice(1).every(Boolean), "only level 1 open on a fresh profile");
  await page.reload();
  await page.click("#soloStart");
  assert((await page.getAttribute('.difficulty-card[data-difficulty="mentalist"]', "aria-checked")) === "true", "selection remembered");
  await page.screenshot({ path: path.join(OUT, "difficulty-desktop.png"), fullPage: true });
  await noErrors(page, "difficulty select");
  await page.context().close();
});

const card = (id) => `.difficulty-card[data-difficulty="${id}"]`;
const PLAY_LABELS = { easy: "PLAY EASY AS FUCK", avg: "PLAY TOUGH LUCK", mentalist: "PLAY MENTALIST" };
const playLabel = (page) => page.$eval("#difficultyStart span", (e) => e.textContent);
/** Rooms on the solo server: every started run creates one. */
const roomCount = () => soloServer.rooms.rooms.size;
/** Resolves once no finite animation or transition is running. */
const settled = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect.getComputedTiming().iterations === Infinity));

await scenario("difficulty select: nothing picked = no Play button and no way to start", async () => {
  const page = await newPage();
  await page.click("#soloStart");
  await waitScreen(page, "difficultyScreen");
  assert((await page.$$(".difficulty-card.selected, .difficulty-card[aria-checked=true]")).length === 0, "no card preselected");
  assert(!(await page.isVisible("#difficultyStart")), "Play hidden");
  assert(!(await page.isVisible("#levelSelect")), "practice hidden");
  const before = roomCount();
  await page.evaluate(() => document.getElementById("difficultyStart").click()); // bypass the hidden state
  await page.waitForTimeout(500);
  assert((await active(page)) === "difficultyScreen" && roomCount() === before, "a forced click starts nothing");
  await noErrors(page, "no selection");
  await page.context().close();
});

await scenario("difficulty select: cards only select; Play label follows; Play starts that difficulty", async () => {
  for (const id of ["easy", "avg", "mentalist"]) {
    const page = await newPage();
    await page.click("#soloStart");
    await waitScreen(page, "difficultyScreen");
    const before = roomCount();
    // Visit the other cards first, then land on this one.
    for (const pick of [...Object.keys(PLAY_LABELS).filter((x) => x !== id), id]) {
      await page.click(card(pick));
      assert((await playLabel(page)) === PLAY_LABELS[pick], `label for ${pick}: ${await playLabel(page)}`);
      assert((await page.$$eval(".difficulty-card.selected", (els) => els.map((e) => e.dataset.difficulty).join())) === pick, `only ${pick} selected`);
    }
    await page.click(card(id)); // tapping the selected card again must not start either
    await page.waitForTimeout(500);
    assert((await active(page)) === "difficultyScreen" && roomCount() === before, "selecting never starts a run");
    await page.click("#difficultyStart");
    await waitScreen(page, "gameScreen");
    const run = await page.evaluate(() => ({ difficulty: document.body.dataset.difficulty, lives: document.querySelectorAll("#livesDisplay i").length, total: document.querySelectorAll("#levelProgress i").length }));
    const expected = { easy: [3, 10], avg: [3, 12], mentalist: [2, 15] }[id];
    assert(run.difficulty === id && run.lives === expected[0] && run.total === expected[1], `${id} run: ${JSON.stringify(run)}`);
    await noErrors(page, `select ${id}`);
    await page.context().close();
  }
});

await scenario("difficulty select: selection is locked while a start is in flight", async () => {
  const page = await newPage();
  await page.click("#soloStart");
  await page.click(card("avg"));
  const before = roomCount();
  // Same task: the extra clicks arrive before the server can reply.
  await page.evaluate(() => {
    const play = document.getElementById("difficultyStart");
    play.click();
    play.click();
    document.querySelector("#levelGrid .level-chip").click();
    document.querySelector('.difficulty-card[data-difficulty="mentalist"]').click();
  });
  await waitScreen(page, "gameScreen");
  assert((await page.evaluate(() => document.body.dataset.difficulty)) === "avg", "starts what the button said");
  assert(roomCount() === before + 1, "exactly one run created");
  await page.context().close();
});

await scenario("difficulty select: keyboard (arrows move and keep focus, Enter/Space select, Enter on Play starts)", async () => {
  const page = await newPage();
  const focused = () => page.evaluate(() => document.activeElement?.dataset?.difficulty || document.activeElement?.id);
  await page.click("#soloStart");
  await waitScreen(page, "difficultyScreen");
  await page.focus("#difficultyBack");
  await page.keyboard.press("Tab");
  assert((await focused()) === "easy", `Tab reaches the first card (${await focused()})`);
  assert(!(await page.isVisible("#difficultyStart")), "focus alone selects nothing");
  await page.keyboard.press("Enter");
  assert((await playLabel(page)) === PLAY_LABELS.easy && (await focused()) === "easy", "Enter selects and keeps focus");
  await page.keyboard.press("ArrowRight");
  assert((await playLabel(page)) === PLAY_LABELS.avg && (await focused()) === "avg", "ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert((await focused()) === "easy", "wraps forward");
  await page.keyboard.press("ArrowLeft");
  assert((await playLabel(page)) === PLAY_LABELS.mentalist && (await focused()) === "mentalist", "wraps back");
  await page.keyboard.press("Space");
  await page.waitForTimeout(500);
  assert((await active(page)) === "difficultyScreen", "Space on a card does not start");
  await page.keyboard.press("Tab");
  assert((await focused()) === "difficultyStart", `next Tab stop is Play (${await focused()})`);
  await page.keyboard.press("Enter");
  await waitScreen(page, "gameScreen");
  assert((await page.evaluate(() => document.body.dataset.difficulty)) === "mentalist", "Enter on Play starts it");
  await noErrors(page, "keyboard");
  await page.context().close();
});

for (const width of [320, 390, 768]) {
  await scenario(`difficulty select on touch ${width}px: Play is in view, tappable, and safe from double-taps`, async () => {
    const page = await newPage({ viewport: { width, height: width < 700 ? 700 : 1024 }, touch: true });
    await page.tap("#soloStart");
    await waitScreen(page, "difficultyScreen");
    await settled(page);
    await page.waitForFunction(() => window.scrollY === 0); // smooth scroll to top has finished
    if (width === 390) await page.screenshot({ path: path.join(OUT, "mobile-difficulty-none.png") });
    const before = roomCount();
    // Double-tap low on a card, exactly where the Play bar is about to appear.
    const spot = await page.evaluate(() => {
      const x = innerWidth / 2;
      const y = innerHeight - 70;
      return { x, y, id: document.elementFromPoint(x, y)?.closest(".difficulty-card")?.dataset.difficulty || null };
    });
    if (width < 700) assert(spot.id, "a card is under the future Play position");
    if (spot.id) {
      await page.touchscreen.tap(spot.x, spot.y);
      await page.touchscreen.tap(spot.x, spot.y);
      await page.waitForTimeout(500);
      assert((await active(page)) === "difficultyScreen" && roomCount() === before, "double-tap does not start a run");
      assert((await playLabel(page)) === PLAY_LABELS[spot.id], "double-tap selects the card");
    }
    for (const id of ["easy", "avg", "mentalist"]) {
      await page.tap(card(id));
      await settled(page);
      const box = await page.evaluate(() => {
        const b = document.getElementById("difficultyStart");
        const r = b.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, w: r.width, vw: innerWidth, vh: innerHeight, clear: b.contains(top), fits: b.scrollWidth <= b.clientWidth && b.querySelector("span").getBoundingClientRect().height < 40 };
      });
      assert(box.h >= 44 && box.w >= 200, `${id} Play size ${box.w}×${box.h}`);
      assert(box.top >= 0 && box.bottom <= box.vh && box.left >= 0 && box.right <= box.vw, `${id} Play in viewport ${JSON.stringify(box)}`);
      assert(box.clear && box.fits, `${id} Play unobstructed, label fits ${JSON.stringify(box)}`);
      await noHorizontalOverflow(page, `difficulty ${id}`);
      if (width !== 768) await page.screenshot({ path: path.join(OUT, `mobile-difficulty-${width}-${id}.png`) });
    }
    if (width === 768) await page.screenshot({ path: path.join(OUT, "tablet-difficulty.png") });
    await page.tap("#difficultyStart");
    await waitScreen(page, "gameScreen");
    assert((await page.evaluate(() => document.body.dataset.difficulty)) === "mentalist", "tapping Play starts the selection");
    await noErrors(page, `touch ${width}`);
    await page.context().close();
  });
}

for (const difficulty of ["easy", "avg", "mentalist"]) {
  await scenario(`solo ${difficulty}: every level renders and is completed through the UI`, async () => {
    const page = await newPage();
    await startSoloRun(page, difficulty);
    const counts = { easy: 10, avg: 12, mentalist: 15 };
    assert((await page.$$eval("#levelProgress i", (e) => e.length)) === counts[difficulty], "progress bar has one segment per level");
    const driver = drive(page);
    await waitScreen(page, "resultScreen", 300000);
    driver.stop();
    const cleared = await page.textContent("#statCleared");
    const mistakes = await page.textContent("#statMistakes");
    assert(cleared === `${counts[difficulty]}/${counts[difficulty]}`, `reached ${cleared}; log ${driver.log.join(" | ")}`);
    assert(mistakes === "0", `no mistakes; log ${driver.log.join(" | ")}`);
    assert(!driver.log.some((l) => l.startsWith("driver error")), driver.log.join(" | "));
    await page.screenshot({ path: path.join(OUT, `solo-${difficulty}-result.png`) });
    // Every level is now unlocked for practice.
    await page.click("#resultDifficulty");
    await waitScreen(page, "difficultyScreen");
    const open = await page.$$eval("#levelGrid .level-chip", (els) => els.filter((e) => !e.disabled).length);
    assert(open === counts[difficulty], `all ${counts[difficulty]} levels unlocked (got ${open})`);
    await noErrors(page, `solo ${difficulty}`);
    await page.context().close();
  });
}

await scenario("solo mentalist: two mistakes = game over, life-loss animation, then practise an unlocked level", async () => {
  const page = await newPage();
  await startSoloRun(page, "mentalist");
  const driver = drive(page, { wrong: (level) => level.number <= 2 });
  await page.waitForFunction(() => document.querySelector("#livesDisplay i.just-lost"), null, { timeout: 30000 });
  await waitScreen(page, "resultScreen", 60000);
  driver.stop();
  assert((await page.textContent("#resultTitle")) === "GAME OVER.", "game over title");
  assert((await page.textContent("#statMistakes")) === "2", "two mistakes");
  // Reached level 2, so levels 1–2 are open for practice; 3+ stay locked.
  await page.click("#resultDifficulty");
  const chips = await page.$$eval("#levelGrid .level-chip", (els) => els.map((e) => e.disabled));
  assert(chips[0] === false && chips[1] === false && chips[2] === true, `unlock state ${chips.slice(0, 4)}`);
  const d2 = drive(page);
  await page.click('#levelGrid .level-chip[data-level="2"]');
  await waitScreen(page, "gameScreen");
  assert((await page.textContent("#roundLabel")).includes("PRACTICE"), "practice label");
  await waitScreen(page, "resultScreen", 30000);
  d2.stop();
  assert((await page.textContent("#resultEyebrow")).includes("PRACTICE"), "practice result");
  await noErrors(page, "mentalist game over");
  await page.context().close();
});

await scenario("solo: a forged unlock token cannot open a locked level", async () => {
  const forged = JSON.stringify({ token: "eyJ2IjoxLCJwIjp7ImVhc3kiOjEwfX0.AAAA", progress: { easy: 10, avg: 12, mentalist: 15 } });
  const page = await newPage({ storage: { "dpt-unlocks": forged, "dpt-difficulty": "easy" } });
  await page.click("#soloStart");
  // The UI uses the stored progress for display only; the server refuses.
  await page.click('#levelGrid .level-chip[data-level="7"]');
  await page.waitForFunction(() => /STILL LOCKED/.test(document.getElementById("toast").textContent), null, { timeout: 8000 });
  assert((await active(page)) === "difficultyScreen", "stayed on difficulty select");
  await page.context().close();
});

await scenario("solo: quitting mid-run (Escape) returns to difficulty select", async () => {
  const page = await newPage();
  await startSoloRun(page, "easy");
  await page.waitForFunction(() => document.getElementById("levelOverlay").hidden, null, { timeout: 15000 });
  await page.keyboard.press("Escape");
  await waitScreen(page, "difficultyScreen");
  await page.waitForTimeout(2500);
  assert((await active(page)) === "difficultyScreen", "no jump to results after quitting");
  await noErrors(page, "solo quit");
  await page.context().close();
});

// ---------- music ----------

const musicState = (page) => page.evaluate(() => {
  const b = document.getElementById("soundToggle");
  const a = window.__lastAudio;
  return { state: b.dataset.musicState, playlist: b.dataset.musicPlaylist, context: b.dataset.musicContext, track: b.dataset.track, count: window.__audioCount, playingCount: window.__audios.filter((x) => !x.paused).length, t: a?.currentTime ?? 0, volume: a?.volume ?? 0, paused: a?.paused ?? true, src: a?.src || "" };
});
async function waitMusic(page, pred, label, timeout = 12000) {
  const end = Date.now() + timeout;
  let s;
  while (Date.now() < end) {
    s = await musicState(page);
    if (pred(s)) return s;
    await page.waitForTimeout(150);
  }
  throw new Error(`${label}: music state ${JSON.stringify(s)}`);
}

await scenario("music: menu track across menus, dedicated difficulty tracks in game, one element, 25% volume", async () => {
  const page = await newPage({ menuFixture: true });
  await page.click("#soloStart"); // a user gesture unlocks audio
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("suspense-tension-background.mp3"), "menu track playing");
  await page.waitForTimeout(1300);
  const m2 = await musicState(page);
  assert(Math.abs(m2.volume - 0.25) < 0.02, `default volume 25% (got ${m2.volume})`);
  // Menu → multiplayer entry keeps the same track (no restart).
  await page.click("#difficultyBack");
  await page.click("#multiStart");
  await waitScreen(page, "multiScreen");
  const m3 = await musicState(page);
  assert(m3.src === m2.src && m3.t >= m2.t, "same menu track continues across screens");
  await page.click("#multiBack");
  // Difficulty → game: switch to the EASY track (real bundled MP3).
  await startSoloRun(page, "easy");
  const easy = await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("damhall-vanity-647858.mp3"), "easy track");
  assert(easy.count === 1, `exactly one audio element (got ${easy.count})`);
  assert(easy.playingCount <= 1, "never two tracks at once");
  // Quit → difficulty select = menu again.
  await page.keyboard.press("Escape");
  await waitScreen(page, "difficultyScreen");
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("suspense-tension-background.mp3"), "back to menu");
  // MENTALIST track.
  await page.click('.difficulty-card[data-difficulty="mentalist"]');
  await page.click("#difficultyStart");
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("redoctopus-bass-trap-648338.mp3"), "mentalist track");
  await page.keyboard.press("Escape");
  await waitScreen(page, "difficultyScreen");
  // TOUGH LUCK uses its own Horror Tension track.
  await page.click('.difficulty-card[data-difficulty="avg"]');
  await page.click("#difficultyStart");
  await waitScreen(page, "gameScreen");
  const avg = await waitMusic(page, (s) => s.context === "avg" && s.state === "playing", "TOUGH LUCK track");
  assert(avg.playlist === "avg" && avg.track.endsWith("difficulty/avg/horror-tension.mp3"), `TOUGH LUCK uses Horror Tension (got ${avg.track})`);
  assert((await musicState(page)).count === 1, "still one audio element after every switch");
  await noErrors(page, "music contexts");
  await page.context().close();
});

await scenario("music: results keep the gameplay track; leaving results returns to menu music", async () => {
  const page = await newPage({ menuFixture: true });
  await startSoloRun(page, "mentalist");
  const driver = drive(page, { wrong: () => true });
  await waitScreen(page, "resultScreen", 60000);
  driver.stop();
  const onResults = await waitMusic(page, (s) => s.state === "playing", "results playing");
  assert(onResults.track.endsWith("redoctopus-bass-trap-648338.mp3"), `results keep the gameplay track (got ${onResults.track})`);
  await page.click("#resultHome");
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("suspense-tension-background.mp3"), "menu after results");
  await page.context().close();
});

await scenario("music: mute persists, SFX is independent, missing menu files don't break difficulty tracks", async () => {
  // No fixture: the real menu files are missing, so the menu context is silent ("unavailable").
  const page = await newPage();
  await page.click("#soloStart");
  await waitMusic(page, (s) => s.state === "unavailable", "menu unavailable without files");
  await page.click('.difficulty-card[data-difficulty="easy"]');
  await page.click("#difficultyStart");
  await waitScreen(page, "gameScreen");
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("damhall-vanity-647858.mp3"), "easy plays even though menu files are missing");
  await page.click("#sfxToggle");
  assert((await musicState(page)).state === "playing", "muting SFX leaves music alone");
  await page.click("#soundToggle");
  await waitMusic(page, (s) => s.paused && s.state === "muted", "music muted");
  // Reloading mid-run rejoins the same solo run, still muted.
  await page.reload();
  assert((await page.getAttribute("#soundToggle", "data-music-state")) === "muted", "music mute persisted");
  assert((await page.getAttribute("#sfxToggle", "data-sfx-state")) === "muted", "SFX mute persisted");
  await waitScreen(page, "gameScreen", 20000);
  await page.mouse.click(5, 300);
  await page.waitForTimeout(800);
  assert(await page.evaluate(() => window.__audios.every((a) => a.paused)), "stays silent while muted");
  await page.context().close();
});

await scenario("music: TOUGH LUCK loops, mutes/unmutes, ignores the SFX toggle, and hands back to the menu track", async () => {
  const page = await newPage({ menuFixture: true });
  const isAvg = (s) => s.state === "playing" && s.track.endsWith("difficulty/avg/horror-tension.mp3");
  // A 2-second fixture, so a real loop happens during the test.
  await page.route("**/assets/audio/difficulty/avg/*.mp3", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(2) }));
  await page.click("#soloStart");
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("suspense-tension-background.mp3"), "menu first");
  await page.evaluate(() => {
    // Samples every frame: two tracks must never be audible together, and wraps count loops.
    window.__maxPlaying = 0;
    window.__wraps = 0;
    let last = { src: "", t: 0 };
    const tick = () => {
      window.__maxPlaying = Math.max(window.__maxPlaying, window.__audios.filter((a) => !a.paused).length);
      const a = window.__lastAudio;
      if (a.src === last.src && a.src.includes("/avg/") && a.currentTime < last.t - 1) window.__wraps += 1;
      last = { src: a.src, t: a.currentTime };
      requestAnimationFrame(tick);
    };
    tick();
  });
  await page.click('.difficulty-card[data-difficulty="avg"]');
  await page.click("#difficultyStart");
  await waitScreen(page, "gameScreen");
  await waitMusic(page, isAvg, "TOUGH LUCK playing");
  assert(await page.evaluate(() => window.__lastAudio.loop), "loop enabled");
  await page.waitForFunction(() => window.__wraps >= 2, null, { timeout: 12000 });
  await waitMusic(page, (s) => isAvg(s) && Math.abs(s.volume - 0.25) < 0.02, "TOUGH LUCK still playing at 25% after looping");
  await page.click("#sfxToggle");
  assert(isAvg(await musicState(page)), "muting SFX leaves TOUGH LUCK music playing");
  await page.click("#soundToggle");
  await waitMusic(page, (s) => s.paused && s.state === "muted", "muted during TOUGH LUCK");
  assert((await page.evaluate(() => localStorage.getItem("dpt-music-muted"))) === "true", "mute preference saved");
  assert((await page.getAttribute("#sfxToggle", "data-sfx-state")) === "muted", "music toggle leaves SFX alone");
  await page.click("#soundToggle");
  await waitMusic(page, (s) => isAvg(s) && Math.abs(s.volume - 0.25) < 0.02, "unmuted back to TOUGH LUCK");
  await page.keyboard.press("Escape");
  await waitScreen(page, "difficultyScreen");
  await page.click("#difficultyBack");
  await waitScreen(page, "homeScreen");
  await waitMusic(page, (s) => s.state === "playing" && s.track.endsWith("suspense-tension-background.mp3"), "menu track restored");
  const end = await page.evaluate(() => ({ max: window.__maxPlaying, count: window.__audioCount }));
  assert(end.max <= 1 && end.count === 1, `one audio element, never two tracks (${JSON.stringify(end)})`);
  await noErrors(page, "avg music");
  await page.context().close();
});

await scenario("music: a missing TOUGH LUCK file is reported and stays silent, with no substitute track", async () => {
  const page = await newPage({ menuFixture: true });
  const warnings = [];
  const requested = [];
  page.on("console", (m) => { if (m.type() === "warning") warnings.push(m.text()); });
  page.on("request", (r) => { if (r.url().endsWith(".mp3")) requested.push(new URL(r.url()).pathname); });
  await page.route("**/assets/audio/difficulty/avg/*.mp3", (route) => route.fulfill({ status: 404, contentType: "text/plain", body: "" }));
  await startSoloRun(page, "avg");
  const s = await waitMusic(page, (x) => x.context === "avg" && x.state === "unavailable", "TOUGH LUCK unavailable");
  assert(s.paused && s.playlist === "avg", `silent, not substituted (${JSON.stringify(s)})`);
  for (let i = 0; i < 50 && !warnings.some((w) => /MISSING FILE/.test(w)); i += 1) await page.waitForTimeout(100);
  assert(warnings.some((w) => /MISSING FILE: assets\/audio\/difficulty\/avg\/horror-tension\.mp3/.test(w)), `reported in the console (${warnings.join(" | ")})`);
  assert(!requested.some((p) => /damhall|redoctopus/.test(p)), `no other difficulty's track requested (${requested.join(", ")})`);
  await page.context().close();
});

// ---------- multiplayer ----------

async function createRoom(page, name) {
  await page.click("#multiStart");
  await waitScreen(page, "multiScreen");
  await page.fill("#hostName", name);
  await page.click("#createRoom");
  await waitScreen(page, "lobbyScreen");
  return (await page.textContent("#lobbyCode")).trim();
}
async function joinRoom(page, name, code) {
  await page.click("#multiStart");
  await waitScreen(page, "multiScreen");
  await page.fill("#joinName", name);
  await page.fill("#roomCode", code);
  await page.click("#joinRoom");
  await waitScreen(page, "lobbyScreen");
}

await scenario("multiplayer: lobby validation (bad code, unknown room, duplicate name)", async () => {
  const host = await newPage({ base: MP });
  const code = await createRoom(host, "Alice");
  const guest = await newPage({ base: MP });
  await guest.click("#multiStart");
  await guest.fill("#joinName", "Bob");
  await guest.fill("#roomCode", "ABC");
  await guest.click("#joinRoom");
  await guest.waitForFunction(() => /6 LETTERS/.test(document.getElementById("toast").textContent));
  await guest.fill("#roomCode", "ZZZZ99");
  await guest.click("#joinRoom");
  await guest.waitForFunction(() => /NO ROOM/.test(document.getElementById("toast").textContent));
  await guest.fill("#joinName", "alice");
  await guest.fill("#roomCode", code);
  await guest.click("#joinRoom");
  await guest.waitForFunction(() => /ALREADY TAKEN/.test(document.getElementById("toast").textContent));
  assert((await active(guest)) === "multiScreen", "guest still on join screen");
  await noErrors(guest, "join validation");
  await host.context().close();
  await guest.context().close();
});

await scenario("multiplayer classic at TOUGH LUCK: host picks difficulty, synced match, reload mid-match, winner", async () => {
  const host = await newPage({ base: MP });
  const guest = await newPage({ base: MP });
  const code = await createRoom(host, "Alice");
  await joinRoom(guest, "Bob", code);
  // Guests can't change difficulty; the host's choice syncs to everyone.
  await guest.click('#lobbyDifficulty [data-difficulty="mentalist"]', { force: true });
  await guest.waitForFunction(() => /ONLY THE HOST/.test(document.getElementById("toast").textContent));
  await host.click('#lobbyDifficulty [data-difficulty="avg"]');
  await guest.waitForFunction(() => document.querySelector("#lobbyDifficulty .selected")?.dataset.difficulty === "avg");
  await guest.click("#readyToggle");
  await host.waitForFunction(() => !document.getElementById("startMatch").disabled);
  await host.screenshot({ path: path.join(OUT, "lobby-desktop.png"), fullPage: true });
  const dh = drive(host);
  let dg = drive(guest, { wrong: (l) => l.number === 2 });
  await host.click("#startMatch");
  await waitScreen(host, "gameScreen");
  await waitScreen(guest, "gameScreen");
  await host.waitForFunction(() => document.getElementById("levelOverlay").hidden, null, { timeout: 15000 });
  assert((await host.textContent("#tierBadge")) === "TOUGH LUCK", "difficulty badge");
  const [hl, gl] = await Promise.all([host.textContent("#levelName"), guest.textContent("#levelName")]);
  assert(hl === gl, `same level on both clients (${hl} / ${gl})`);
  await host.screenshot({ path: path.join(OUT, "game-desktop.png") });
  await guest.waitForFunction(() => document.getElementById("roundNumber").textContent === "03", null, { timeout: 60000 });
  dg.stop();
  await guest.reload();
  await waitScreen(guest, "gameScreen", 20000);
  dg = drive(guest);
  assert((await host.$$eval("#opponents li", (els) => els.length)) === 2, "no duplicate player after reconnect");
  await waitScreen(host, "winnerScreen", 120000);
  await waitScreen(guest, "winnerScreen", 20000);
  dh.stop();
  dg.stop();
  assert(/ALICE WINS/.test(await host.textContent("#winnerTitle")), `host won (${await host.textContent("#winnerTitle")})`);
  assert((await host.textContent("#winnerMode")).includes("TOUGH LUCK"), "winner screen names the difficulty");
  await host.screenshot({ path: path.join(OUT, "winner-desktop.png") });
  await noErrors(host, "classic host");
  await noErrors(guest, "classic guest");
  await host.context().close();
  await guest.context().close();
});

await scenario("multiplayer last one standing at MENTALIST: 2 lives, elimination, spectator", async () => {
  const pages = [await newPage({ base: MP }), await newPage({ base: MP }), await newPage({ base: MP })];
  const [a, b, c] = pages;
  const code = await createRoom(a, "Ana");
  await joinRoom(b, "Ben", code);
  await joinRoom(c, "Cy", code);
  await b.click("#readyToggle");
  await c.click("#readyToggle");
  await a.click('#lobbyDifficulty [data-difficulty="mentalist"]');
  await a.click("#modeList .mode-card:nth-child(2)");
  await b.waitForFunction(() => document.querySelector("#modeList .selected")?.textContent.includes("LAST ONE STANDING"));
  await a.waitForFunction(() => !document.getElementById("startMatch").disabled);
  const drivers = [drive(a), drive(b, { wrong: () => true }), drive(c, { wrong: (l) => l.number >= 2 })];
  await a.click("#startMatch");
  await b.waitForFunction(() => !document.getElementById("spectatorBanner").hidden, null, { timeout: 90000 });
  assert((await b.$$eval("#livesDisplay i", (els) => els.length)) === 2, "Mentalist shows 2 lives");
  await b.screenshot({ path: path.join(OUT, "spectator.png") });
  await waitScreen(a, "winnerScreen", 150000);
  drivers.forEach((d) => d.stop());
  assert(/ANA WINS/.test(await a.textContent("#winnerTitle")), "survivor wins");
  for (const p of pages) await noErrors(p, "survival");
  for (const p of pages) await p.context().close();
});

await scenario("multiplayer chaos: personal modifiers; host can remove a player; host leaving migrates", async () => {
  const host = await newPage({ base: MP });
  const guest = await newPage({ base: MP });
  const pest = await newPage({ base: MP });
  const code = await createRoom(host, "Host");
  await joinRoom(guest, "Guest", code);
  await joinRoom(pest, "Pest", code);
  await host.waitForFunction(() => document.querySelectorAll("#playerList .kick-button").length === 2);
  await host.click("#playerList li:nth-child(3) .kick-button");
  await pest.waitForFunction(() => /REMOVED YOU/.test(document.getElementById("toast").textContent));
  await guest.click("#readyToggle");
  await host.click("#modeList .mode-card:nth-child(3)");
  await host.waitForFunction(() => !document.getElementById("startMatch").disabled);
  const drivers = [drive(host), drive(guest)];
  await host.click("#startMatch");
  let sawModifier = false;
  for (let i = 0; i < 40 && !sawModifier; i += 1) {
    sawModifier = await host.evaluate(() => !document.getElementById("modifierTag").hidden || !document.getElementById("overlayModifier").hidden);
    if (!sawModifier) await host.waitForTimeout(400);
  }
  assert(sawModifier, "a chaos modifier was shown");
  await host.screenshot({ path: path.join(OUT, "chaos.png") });
  await waitScreen(host, "winnerScreen", 150000);
  drivers.forEach((d) => d.stop());
  // Back in the lobby, the host leaves: the guest inherits the room.
  await guest.click("#mpToLobby");
  await host.click("#mpToLobby");
  await host.click("#lobbyLeave");
  await guest.waitForFunction(() => !document.getElementById("startMatch").hidden, null, { timeout: 6000 });
  await noErrors(host, "chaos");
  await noErrors(guest, "chaos");
  for (const p of [host, guest, pest]) await p.context().close();
});

await scenario("mentalist timer: solo and both multiplayer clients count down from 15 s with the server", async () => {
  // Compares the on-screen countdown with the server's own deadline (same machine, same clock).
  const inSync = async (page, round, label) => {
    const { shown, now } = await page.evaluate(() => ({ shown: parseFloat(document.getElementById("timer").textContent), now: Date.now() }));
    const expected = (round.baseDeadline - now) / 1000;
    assert(Math.abs(shown - expected) < 0.4, `${label}: shows ${shown}, server has ${expected.toFixed(2)} s left`);
    return shown;
  };
  const roundOf = (page, code) => serverFor(page.base).rooms.rooms.get(code).game.round;
  const started = (page) => page.waitForFunction(() => document.getElementById("levelOverlay").hidden && document.querySelector("#actionArea button:not([disabled])"), null, { timeout: 15000 });
  const pastTen = (page) => page.waitForFunction(() => parseFloat(document.getElementById("timer").textContent) < 4.5, null, { timeout: 20000 });

  const solo = async () => {
    const page = await newPage();
    await startSoloRun(page, "mentalist");
    await started(page);
    const code = await page.evaluate(() => JSON.parse(sessionStorage.getItem("dpt-session")).code);
    const round = roundOf(page, code);
    assert(round.baseDeadline - round.startsAt === 15000, "server deadline is 15 s");
    const first = await inSync(page, round, "solo start");
    assert(first > 13 && first <= 15, `solo starts near 15 (got ${first})`);
    await pastTen(page);
    await inSync(page, round, "solo after 10 s");
    assert(await page.isEnabled("#actionArea button"), "still answerable after 10 s");
    await page.waitForFunction(() => document.querySelector("#livesDisplay i.just-lost"), null, { timeout: 10000 });
    assert(Date.now() >= round.baseDeadline, "the life is lost only after the full 15 s");
    await noErrors(page, "solo timer");
    await page.context().close();
  };
  const multi = async () => {
    const host = await newPage({ base: MP });
    const guest = await newPage({ base: MP });
    const code = await createRoom(host, "Tick");
    await joinRoom(guest, "Tock", code);
    await host.click('#lobbyDifficulty [data-difficulty="mentalist"]');
    await guest.waitForFunction(() => /15S/.test(document.querySelector("#lobbyDifficulty .selected")?.textContent) && document.querySelector("#lobbyDifficulty .selected").dataset.difficulty === "mentalist");
    await guest.click("#readyToggle");
    await host.waitForFunction(() => !document.getElementById("startMatch").disabled);
    await host.click("#startMatch");
    await Promise.all([started(host), started(guest)]);
    const round = roundOf(host, code);
    assert(round.baseDeadline - round.startsAt === 15000, "match deadline is 15 s");
    const shown = await Promise.all([inSync(host, round, "host"), inSync(guest, round, "guest")]);
    assert(shown.every((x) => x > 13 && x <= 15), `both start near 15 (got ${shown})`);
    await Promise.all([pastTen(host), pastTen(guest)]);
    await Promise.all([inSync(host, round, "host after 10 s"), inSync(guest, round, "guest after 10 s")]);
    assert(await guest.isEnabled("#actionArea button"), "guest can still answer after 10 s");
    for (const p of [host, guest]) { await noErrors(p, "match timer"); await p.context().close(); }
  };
  await Promise.all([solo(), multi()]);
});

// ---------- responsive + accessibility ----------

await scenario("creator credit: centred under the main menu, never overlapping or clipped, menu only", async () => {
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [844, 390], [1280, 720], [1920, 1080]]) {
    const label = `${width}x${height}`;
    const page = await newPage({ viewport: { width, height } });
    const m = await page.evaluate(() => {
      const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      const row = document.querySelector(".home-credit");
      return { text: row.textContent, credit: box(".home-credit span"), strip: box(".bottom-strip"), footer: box(".site-footer"), clipped: row.scrollWidth > row.clientWidth || row.scrollHeight > row.clientHeight, vw: document.documentElement.clientWidth, pageH: document.documentElement.scrollHeight, vh: innerHeight };
    });
    assert(m.text === "CREATED BY ARR0W", `${label}: text ${m.text}`);
    assert(Math.abs((m.credit.left + m.credit.right) / 2 - m.vw / 2) <= 2, `${label}: centred ${JSON.stringify(m)}`);
    assert(m.credit.top >= m.strip.bottom && m.credit.bottom <= m.footer.top, `${label}: between menu and footer ${JSON.stringify(m)}`);
    assert(!m.clipped && m.credit.left >= 0 && m.credit.right <= m.vw, `${label}: not clipped ${JSON.stringify(m)}`);
    if (height === 1080) assert(m.pageH <= m.vh, `${label}: no new vertical scroll (${m.pageH})`);
    await noHorizontalOverflow(page, `home ${label}`);
    if (width === 390 || width === 1280) await page.screenshot({ path: path.join(OUT, `home-credit-${width}.png`), fullPage: true });
    await page.click("#soloStart");
    await waitScreen(page, "difficultyScreen");
    assert(!(await page.isVisible(".home-credit")), `${label}: hidden off the main menu`);
    await noErrors(page, `credit ${label}`);
    await page.context().close();
  }
});

await scenario("responsive 320px: the longer TOUGH LUCK name fits in game and lobby", async () => {
  const page = await newPage({ viewport: { width: 320, height: 700 } });
  await startSoloRun(page, "avg");
  await page.waitForFunction(() => document.getElementById("levelOverlay").hidden, null, { timeout: 15000 });
  const badge = await page.$eval("#tierBadge", (e) => ({ text: e.textContent, fits: e.scrollWidth <= e.clientWidth, right: e.getBoundingClientRect().right }));
  assert(badge.text === "TOUGH LUCK" && badge.fits && badge.right <= 320, `badge ${JSON.stringify(badge)}`);
  await noHorizontalOverflow(page, "tough luck game");
  await page.screenshot({ path: path.join(OUT, "mobile-tough-luck-game.png") });
  await page.keyboard.press("Escape");
  await waitScreen(page, "difficultyScreen");
  await page.click("#difficultyBack");
  await createRoom(page, "Lucky");
  await page.click('#lobbyDifficulty [data-difficulty="avg"]');
  await page.waitForFunction(() => document.querySelector("#lobbyDifficulty .selected")?.dataset.difficulty === "avg");
  const pill = await page.$eval("#lobbyDifficulty .selected", (e) => ({ text: e.textContent, fits: e.scrollWidth <= e.clientWidth }));
  assert(pill.text.startsWith("TOUGH LUCK") && pill.fits, `pill ${JSON.stringify(pill)}`);
  await noHorizontalOverflow(page, "tough luck lobby");
  await noErrors(page, "tough luck 320");
  await page.context().close();
});

for (const width of [320, 360, 375, 390, 430, 768]) {
  await scenario(`responsive ${width}px: no horizontal scroll on any screen; touch targets ≥ 44px`, async () => {
    const vp = { width, height: width < 700 ? 800 : 1024 };
    const page = await newPage({ viewport: vp });
    await noHorizontalOverflow(page, "home");
    await page.click("#soloStart");
    await waitScreen(page, "difficultyScreen");
    await noHorizontalOverflow(page, "difficulty");
    if (width === 390) await page.screenshot({ path: path.join(OUT, "mobile-difficulty.png"), fullPage: true });
    // Mentalist level 1 (tiles + rule), then a deliberate game over for the results screen.
    await page.click('.difficulty-card[data-difficulty="mentalist"]');
    await page.click("#difficultyStart");
    await waitScreen(page, "gameScreen");
    await page.waitForFunction(() => document.getElementById("levelOverlay").hidden && document.querySelector("#actionArea .q-option"), null, { timeout: 15000 });
    await noHorizontalOverflow(page, "game");
    const small = await page.$$eval("#actionArea button", (els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
    assert(small === 0, `${small} answer buttons smaller than 44px`);
    if (width === 390 || width === 320) await page.screenshot({ path: path.join(OUT, `mobile-game-${width}.png`), fullPage: true });
    const d = drive(page, { wrong: () => true });
    await waitScreen(page, "resultScreen", 60000);
    d.stop();
    await noHorizontalOverflow(page, "results");
    await page.click("#resultHome");
    await page.click("#multiStart");
    await noHorizontalOverflow(page, "multiplayer entry");
    await page.fill("#hostName", `W${width}`);
    await page.click("#createRoom");
    await waitScreen(page, "lobbyScreen");
    await noHorizontalOverflow(page, "lobby");
    if (width === 390) await page.screenshot({ path: path.join(OUT, "mobile-lobby.png"), fullPage: true });
    await noErrors(page, `responsive ${width}`);
    await page.context().close();
  });
}

await scenario("reduced motion: screen animations are disabled", async () => {
  const page = await newPage({ reducedMotion: "reduce" });
  await page.click("#soloStart");
  await waitScreen(page, "difficultyScreen");
  const anim = await page.evaluate(() => getComputedStyle(document.getElementById("difficultyScreen")).animationName);
  assert(anim === "none", `screen animation is ${anim}`);
  await page.context().close();
});

// ---------- done ----------
await browser.close();
await soloServer.close();
await mpServer.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} e2e scenarios passed. Screenshots: ${OUT}`);
process.exit(failed.length ? 1 : 0);
