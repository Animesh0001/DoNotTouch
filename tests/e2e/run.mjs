// End-to-end tests in a real browser (installed Google Chrome via playwright-core).
// Starts the game server in-process (serving the frontend too), then drives solo and
// multiplayer with an on-screen bot. Run: npm run test:e2e
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createGameServer } from "../../server/app.js";
import { loadConfig } from "../../server/config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, "../../test-results");
mkdirSync(OUT, { recursive: true });
const BOT = path.join(here, "bot.js");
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
    console.log(`✖ ${name}\n   ${error.stack?.split("\n").slice(0, 3).join("\n   ")}`);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

// ---------- server ----------
const config = loadConfig({ NODE_ENV: "test", SERVE_STATIC: "true", PORT: "0", MAX_CONNECTIONS_PER_IP: "200", ROOM_CREATES_PER_MINUTE: "200", LOBBY_GRACE_MS: "20000", HOST_GRACE_MS: "3000" });
const MP_LEVELS = [2, 12, 14, 13, 11, 15, 10];
const server = createGameServer({
  config,
  log: () => {},
  gameOptions: { levels: MP_LEVELS, timings: { countdownMs: 1500, introMs: 700, introLongMs: 1200, chaosIntroMs: 1300, revealMs: 1100, latencyGraceMs: 350 } }
});
const address = await server.listen(0, "127.0.0.1");
const BASE = `http://localhost:${address.port}`;

const browser = await chromium.launch({ channel: "chrome", headless: true });

// A tiny valid WAV (served as the first music track) so the music controller has audio.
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

async function newPage({ viewport = { width: 1280, height: 860 }, music = false } = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript({ path: BOT });
  await context.addInitScript(() => {
    const A = window.Audio;
    window.__audioCount = 0;
    window.Audio = function (...args) {
      window.__audioCount += 1;
      const el = new A(...args);
      window.__lastAudio = el;
      return el;
    };
    window.Audio.prototype = A.prototype;
  });
  await context.route("**/assets/music/*.mp3", (route) => {
    if (music && route.request().url().endsWith("track-01.mp3")) return route.fulfill({ status: 200, contentType: "audio/wav", body: WAV });
    return route.fulfill({ status: 404, body: "" });
  });
  const page = await context.newPage();
  page.consoleErrors = [];
  page.on("console", (msg) => { if (msg.type() === "error") page.consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => page.consoleErrors.push(String(err)));
  await page.goto(BASE);
  return page;
}

const active = (page) => page.evaluate(() => document.querySelector(".screen.active")?.id);
async function waitScreen(page, id, timeout = 30000) {
  await page.waitForFunction((target) => document.querySelector(".screen.active")?.id === target, id, { timeout });
}
async function noErrors(page, label) {
  const botErrors = await page.evaluate(() => window.__bot.errors);
  const all = [...page.consoleErrors, ...botErrors].filter((e) => !/favicon|ERR_FILE_NOT_FOUND|404/.test(e));
  assert(all.length === 0, `${label}: page errors: ${all.join(" | ")}`);
}
async function noHorizontalOverflow(page, label) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw <= iw + 1, `${label}: horizontal overflow (${sw}px > ${iw}px)`);
}

// ---------- solo ----------

await scenario("solo: all 15 levels playable start to finish", async () => {
  const page = await newPage();
  await page.evaluate(() => { window.__bot.enabled = true; });
  await page.click("#soloStart");
  await waitScreen(page, "gameScreen");
  const overlay = await page.textContent("#overlayIntroTitle");
  assert(/HOW IT WORKS/.test(overlay), "level 1 shows the how-it-works intro");
  assert((await page.textContent("#tierBadge")) === "EASY", "difficulty label shown");
  assert((await page.$$eval("#levelProgress i", (e) => e.length)) === 15, "15-segment progress bar");
  await waitScreen(page, "resultScreen", 240000);
  const log = await page.evaluate(() => window.__bot.feedback.filter((f) => !/POINTS|NERVES/.test(f)));
  const cleared = await page.textContent("#statCleared");
  const mistakes = await page.textContent("#statMistakes");
  const title = await page.textContent("#resultTitle");
  await page.screenshot({ path: path.join(OUT, "solo-result.png") });
  assert(cleared === "15/15", `cleared ${cleared}, mistakes ${mistakes}, bot log ${JSON.stringify(log)}`);
  assert(mistakes === "0", "no mistakes (so the do-nothing level 10 was won too)");
  assert(title !== "NICE TRY.", "a full clear is not a game over");
  await noErrors(page, "solo");
  await page.context().close();
});

await scenario("solo: three mistakes ends the run (game over)", async () => {
  const page = await newPage();
  await page.evaluate(() => { window.__bot.enabled = true; window.__bot.mistakes = ["FORBIDDEN BUTTON", "COLOR CONFUSION"]; });
  await page.click("#soloStart");
  await waitScreen(page, "resultScreen", 90000);
  assert((await page.textContent("#resultTitle")) === "NICE TRY.", "game over title");
  assert((await page.textContent("#statMistakes")) === "3", "three mistakes recorded");
  await noErrors(page, "solo game over");
  await page.context().close();
});

await scenario("solo regression: leaving mid-feedback never jumps to results; Escape quits", async () => {
  const page = await newPage();
  await page.evaluate(() => { window.__bot.enabled = true; });
  await page.click("#soloStart");
  await page.waitForFunction(() => /POINTS/.test(document.getElementById("feedback").textContent), null, { timeout: 20000 });
  await page.keyboard.press("Escape");
  await waitScreen(page, "homeScreen");
  await page.waitForTimeout(3500);
  assert((await active(page)) === "homeScreen", "stayed on home screen after Escape");
  // Same via the menu button.
  await page.click("#soloStart");
  await page.waitForFunction(() => /POINTS/.test(document.getElementById("feedback").textContent), null, { timeout: 20000 });
  await page.click("#backHome");
  await page.waitForTimeout(3500);
  assert((await active(page)) === "homeScreen", "stayed on home screen after MAIN MENU");
  await noErrors(page, "solo regression");
  await page.context().close();
});

// ---------- music ----------

await scenario("music: one audio element, keeps playing across screens, mute persists", async () => {
  const page = await newPage({ music: true });
  await page.click("#soloStart");
  await page.waitForFunction(() => document.getElementById("soundToggle").dataset.musicState === "playing", null, { timeout: 10000 });
  const t1 = await page.evaluate(() => window.__lastAudio.currentTime);
  await page.click("#backHome");
  await page.click("#multiStart");
  await waitScreen(page, "multiScreen");
  await page.click("#multiBack");
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => ({ count: window.__audioCount, t: window.__lastAudio.currentTime, paused: window.__lastAudio.paused, src: window.__lastAudio.src }));
  assert(info.count === 1, `exactly one music element (got ${info.count})`);
  assert(!info.paused && info.t > t1, "same track kept playing (not restarted) across screens");
  // SFX toggle is independent of music.
  await page.click("#sfxToggle");
  assert((await page.getAttribute("#soundToggle", "data-music-state")) === "playing", "muting SFX leaves music alone");
  await page.click("#soundToggle");
  await page.waitForTimeout(700);
  assert(await page.evaluate(() => window.__lastAudio.paused), "music paused after mute");
  await page.reload();
  assert((await page.getAttribute("#soundToggle", "data-music-state")) === "muted", "music mute persisted across reload");
  assert((await page.getAttribute("#sfxToggle", "data-sfx-state")) === "muted", "SFX mute persisted across reload");
  await page.click("#soloStart");
  await page.waitForTimeout(800);
  assert(await page.evaluate(() => !window.__lastAudio || window.__lastAudio.paused), "stays muted when starting a game");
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
  const host = await newPage();
  const code = await createRoom(host, "Alice");
  const guest = await newPage();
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

await scenario("multiplayer: classic battle — lobby, ready, live match, reload mid-match, winner screen", async () => {
  const host = await newPage();
  const guest = await newPage();
  const code = await createRoom(host, "Alice");
  assert(/^[A-Z0-9]{6}$/.test(code), "six-character room code shown");
  assert(await host.isDisabled("#startMatch"), "start disabled with one player");
  await joinRoom(guest, "Bob", code);
  await host.waitForFunction(() => document.getElementById("playerCount").textContent.startsWith("2 /"));
  assert((await host.textContent("#playerList")).includes("♛ HOST"), "host indicator");
  assert(await host.isDisabled("#startMatch"), "start disabled until guest is ready");
  assert(await guest.isHidden("#startMatch"), "guest has no start button");
  assert(/WAITING FOR THE HOST|READY UP/.test(await guest.textContent("#lobbyHint")), "guest sees waiting hint");
  await guest.click("#readyToggle");
  await host.waitForFunction(() => !document.getElementById("startMatch").disabled);
  await host.screenshot({ path: path.join(OUT, "lobby-desktop.png") });
  await guest.evaluate(() => { window.__bot.enabled = true; window.__bot.mistakes = ["REVERSE PSYCHOLOGY", "FAKE ALERT"]; });
  await host.evaluate(() => { window.__bot.enabled = true; });
  await host.click("#startMatch");
  await waitScreen(host, "gameScreen");
  await waitScreen(guest, "gameScreen");
  await host.waitForFunction(() => document.querySelectorAll("#opponents li").length === 2);
  // Synchronised round info on both clients.
  await host.waitForFunction(() => document.getElementById("levelOverlay").hidden, null, { timeout: 15000 });
  const [hLevel, gLevel] = await Promise.all([host.textContent("#levelName"), guest.textContent("#levelName")]);
  assert(hLevel === gLevel, `same level on both clients (${hLevel} / ${gLevel})`);
  await host.screenshot({ path: path.join(OUT, "game-desktop.png") });
  // Reload the guest mid-match: it must come back into the same seat.
  await guest.waitForFunction(() => document.getElementById("levelName").textContent === "FAKE ALERT", null, { timeout: 60000 });
  await guest.reload();
  await waitScreen(guest, "gameScreen", 20000);
  await guest.evaluate(() => { window.__bot.enabled = true; window.__bot.mistakes = ["REVERSE PSYCHOLOGY", "FAKE ALERT"]; });
  const rows = await host.$$eval("#opponents li", (els) => els.length);
  assert(rows === 2, "no duplicate player after reconnect");
  await waitScreen(host, "winnerScreen", 120000);
  await waitScreen(guest, "winnerScreen", 20000);
  const title = await host.textContent("#winnerTitle");
  assert(/ALICE WINS/.test(title), `host won (${title})`);
  const ranks = await host.$$eval("#rankBody tr", (trs) => trs.map((t) => t.textContent));
  assert(ranks.length === 2 && ranks[0].includes("Alice"), "final rankings");
  assert(/[1-9]/.test(await guest.$eval("#rankBody tr:nth-child(2) td.bad", (td) => td.textContent)), "mistakes shown");
  await host.screenshot({ path: path.join(OUT, "winner-desktop.png") });
  // Return to lobby, then Play Again starts a new match for both.
  await guest.click("#mpToLobby");
  await waitScreen(guest, "lobbyScreen");
  await host.click("#mpPlayAgain");
  await waitScreen(host, "gameScreen");
  await waitScreen(guest, "gameScreen");
  await noErrors(host, "classic host");
  await noErrors(guest, "classic guest");
  await host.context().close();
  await guest.context().close();
});

await scenario("multiplayer: last one standing — elimination, spectator mode, survivor wins", async () => {
  const pages = [await newPage(), await newPage(), await newPage()];
  const [a, b, c] = pages;
  const code = await createRoom(a, "Ana");
  await joinRoom(b, "Ben", code);
  await joinRoom(c, "Cy", code);
  await b.click("#readyToggle");
  await c.click("#readyToggle");
  await a.click('#modeList .mode-card:nth-child(2)');
  await b.waitForFunction(() => document.querySelector("#modeList .selected")?.textContent.includes("LAST ONE STANDING"));
  await a.waitForFunction(() => !document.getElementById("startMatch").disabled);
  const all = ["COLOR CONFUSION", "REVERSE PSYCHOLOGY", "FAKE ALERT", "LIGHTNING REFLEX", "MEMORY TRAP", "FINAL CHAOS", "RESTRAINT TEST"];
  await a.evaluate(() => { window.__bot.enabled = true; });
  await b.evaluate((m) => { window.__bot.enabled = true; window.__bot.mistakes = m; }, all);
  await c.evaluate((m) => { window.__bot.enabled = true; window.__bot.mistakes = m.slice(1, 4); }, all);
  await a.click("#startMatch");
  await b.waitForFunction(() => !document.getElementById("spectatorBanner").hidden, null, { timeout: 90000 });
  await a.waitForFunction(() => [...document.querySelectorAll("#eventFeed .feed-item")].some((f) => /Ben ELIMINATED/.test(f.textContent)), null, { timeout: 10000 });
  await b.screenshot({ path: path.join(OUT, "spectator.png") });
  await waitScreen(a, "winnerScreen", 150000);
  assert(/ANA WINS/.test(await a.textContent("#winnerTitle")), "survivor wins");
  for (const p of pages) await noErrors(p, "survival");
  for (const p of pages) await p.context().close();
});

await scenario("multiplayer: chaos battle shows personal modifiers; host can remove a player", async () => {
  const host = await newPage();
  const guest = await newPage();
  const pest = await newPage();
  const code = await createRoom(host, "Host");
  await joinRoom(guest, "Guest", code);
  await joinRoom(pest, "Pest", code);
  await host.waitForFunction(() => document.querySelectorAll("#playerList .kick-button").length === 2);
  host.once("dialog", (d) => d.accept());
  await host.click("#playerList li:nth-child(3) .kick-button");
  await pest.waitForFunction(() => /REMOVED YOU/.test(document.getElementById("toast").textContent));
  assert((await active(pest)) === "multiScreen", "kicked player back on the join screen");
  await guest.click("#readyToggle");
  await host.click('#modeList .mode-card:nth-child(3)');
  await host.waitForFunction(() => !document.getElementById("startMatch").disabled);
  await host.evaluate(() => { window.__bot.enabled = true; });
  await guest.evaluate(() => { window.__bot.enabled = true; });
  await host.click("#startMatch");
  let sawModifier = false;
  for (let i = 0; i < 40 && !sawModifier; i += 1) {
    sawModifier = await host.evaluate(() => !document.getElementById("modifierTag").hidden || !document.getElementById("overlayModifier").hidden);
    if (!sawModifier) await host.waitForTimeout(500);
  }
  assert(sawModifier, "a chaos modifier was shown");
  await host.screenshot({ path: path.join(OUT, "chaos.png") });
  await waitScreen(host, "winnerScreen", 150000);
  await noErrors(host, "chaos");
  await noErrors(guest, "chaos");
  for (const p of [host, guest, pest]) await p.context().close();
});

await scenario("multiplayer: host leaving hands the room to the next player", async () => {
  const host = await newPage();
  const guest = await newPage();
  const code = await createRoom(host, "Hoster");
  await joinRoom(guest, "Heir", code);
  await host.click("#lobbyLeave");
  await guest.waitForFunction(() => !document.getElementById("startMatch").hidden, null, { timeout: 5000 });
  assert(/YOU'RE THE HOST|HOST/.test(await guest.textContent("#toast")), "new host notified");
  await host.context().close();
  await guest.context().close();
});

// ---------- mobile ----------

await scenario("mobile (390×844): every screen fits without horizontal scrolling", async () => {
  const vp = { width: 390, height: 844 };
  const a = await newPage({ viewport: vp });
  const b = await newPage({ viewport: vp });
  await noHorizontalOverflow(a, "home");
  await a.screenshot({ path: path.join(OUT, "mobile-home.png") });
  const code = await createRoom(a, "MobileAna");
  await noHorizontalOverflow(a, "lobby");
  await joinRoom(b, "MobileBen", code);
  await b.click("#readyToggle");
  await a.waitForFunction(() => !document.getElementById("startMatch").disabled);
  await a.screenshot({ path: path.join(OUT, "mobile-lobby.png"), fullPage: true });
  await a.evaluate(() => { window.__bot.enabled = true; });
  await b.evaluate(() => { window.__bot.enabled = true; });
  await a.click("#startMatch");
  await waitScreen(a, "gameScreen");
  await a.waitForFunction(() => document.getElementById("levelName").textContent === "FAKE ALERT" && document.getElementById("levelOverlay").hidden, null, { timeout: 60000 });
  await noHorizontalOverflow(a, "game");
  await a.screenshot({ path: path.join(OUT, "mobile-game.png"), fullPage: true });
  await waitScreen(a, "winnerScreen", 150000);
  await noHorizontalOverflow(a, "winner");
  await a.screenshot({ path: path.join(OUT, "mobile-winner.png"), fullPage: true });
  const s = await newPage({ viewport: vp });
  await s.click("#soloStart");
  await s.waitForFunction(() => document.getElementById("levelOverlay").hidden, null, { timeout: 10000 });
  await noHorizontalOverflow(s, "solo game");
  await s.screenshot({ path: path.join(OUT, "mobile-solo.png"), fullPage: true });
  for (const p of [a, b, s]) await p.context().close();
});

// ---------- done ----------
await browser.close();
await server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} e2e scenarios passed. Screenshots: ${OUT}`);
process.exit(failed.length ? 1 : 0);
