# DON'T PRESS THAT! — Red Alert Edition

A reflex and mind-game party game for the browser. Play 15 levels of solo training, or
open a private room for 2–8 friends with real-time multiplayer. A Node.js + Socket.IO
server runs the clock, generates every challenge and does all the scoring, so players
can't fake their results.

- **Solo training:** 15 levels across four difficulty tiers, with three lives, a timer, speed bonuses and a results screen.
- **Multiplayer:** private rooms with 6-character codes, a lobby with ready-up, three game modes, reconnection and a winner screen.
- **No framework or bundler on the frontend:** plain HTML, CSS and ES modules, deployed as a static site.

## Project structure

```text
├── index.html               # all screens (home, game, multiplayer entry, lobby, winner, results)
├── css/styles.css           # RED ALERT styles (original rules + appended Phase 2 section)
├── js/                      # browser code
│   ├── app.js               # screen routing; wires solo + multiplayer
│   ├── game.js              # solo engine (local, uses shared rules)
│   ├── round.js             # runs one round on screen: renderer, synced timer, chaos visuals
│   ├── challenges/          # renderers keyed by spec.ui: choice, signal, sequence, alerts
│   ├── multiplayer/
│   │   ├── net.js           # Socket.IO connection, acks, server-clock sync
│   │   ├── index.js         # controller: create/join/rejoin, lobby, match events
│   │   └── views.js         # lobby, standings and winner rendering
│   ├── ui/hud.js            # level strip, progress bar, overlays, stamps, event feed
│   ├── sfx.js               # sound effects (separate from music)
│   ├── music.js             # background music controller (unchanged)
│   ├── config.js            # resolves the game-server URL
│   ├── env.js               # runtime config, generated at deploy time
│   └── questions.js         # backwards-compatible re-export of the levels
├── shared/                  # rules used by BOTH browser and server
│   ├── levels.js            # the 15 level definitions (data)
│   ├── challenges/          # challenge types: generate / validate / timeout / solution
│   ├── scoring.js  modes.js  modifiers.js  protocol.js  rng.js
├── server/                  # Node.js + Express + Socket.IO (deployed to Render)
│   ├── index.js             # entry point
│   ├── app.js               # HTTP server, CORS, health check, Socket.IO setup
│   ├── socket.js            # event wiring, rate limits, payload checks, latency probes
│   ├── config.js            # environment variables
│   ├── rooms/RoomManager.js # rooms, host controls, reconnection, cleanup
│   ├── game/GameSession.js  # authoritative match engine
│   ├── game/ranking.js      # final standings per mode
│   └── security/rateLimit.js
├── tests/
│   ├── unit/                # challenge rules, scoring, sanitising, rankings, limits
│   ├── integration/         # real server + socket.io-client
│   └── e2e/                 # headless Chrome: solo, multiplayer, music, mobile
├── scripts/                 # write-env.mjs (Vercel build), check-syntax.mjs
├── assets/music/            # drop licensed track-01.mp3 … track-05.mp3 here
├── vercel.json  .vercelignore  render.yaml  .env.example
└── eslint.config.js  package.json
```

## Local development

Requires Node.js 20 or newer.

```bash
npm install
npm run dev          # game server + frontend on http://localhost:3001 (auto-restarts on change)
```

Open http://localhost:3001 in two or more browser windows to test multiplayer. Each
**tab** is a separate player: seats are stored in `sessionStorage`, so use separate tabs
or windows, not the same tab twice.

You can also serve the frontend separately (for example `python -m http.server 8000`).
The page then connects to `http://localhost:3001`, so keep `npm run dev` running too.

### Checks

```bash
npm run lint         # ESLint (browser, shared, server, tests)
npm run check        # parses every JS file (no bundler, so this is the "build" check)
npm test             # unit + integration tests (~1 minute)
npm run test:e2e     # browser tests in installed Google Chrome (~5 minutes)
npm run test:e2e -- mobile   # run only scenarios whose name contains "mobile"
```

The E2E suite needs Google Chrome installed. It saves screenshots to `test-results/`.

## Environment variables

**Game server** (Render, or `.env` locally; see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Port to listen on (Render sets it automatically). |
| `CORS_ORIGINS` | *(empty)* | Comma-separated list of browser origins allowed to connect, e.g. `https://dont-press-that.vercel.app`. **Required in production.** |
| `CORS_ALLOW_LOCALHOST` | `true` outside production | Also allow any `http://localhost:*` origin. |
| `TRUST_PROXY` | `true` in production | Read the client IP from `X-Forwarded-For` (one hop) for rate limiting. |
| `SERVE_STATIC` | `true` outside production | Serve the frontend from the game server. |
| `MAX_ROOMS` | `500` | Maximum number of rooms on the server at once. |
| `MAX_CONNECTIONS_PER_IP` | `24` | Maximum simultaneous sockets from one IP. |
| `ROOM_CREATES_PER_MINUTE` | `10` | Room-creation limit per IP. |
| `LOBBY_GRACE_MS` | `30000` | How long a disconnected player keeps their lobby seat. |
| `HOST_GRACE_MS` | `10000` | How long a disconnected host has to come back before host moves to another player. |
| `EMPTY_ROOM_TTL_MS` | `120000` | How long a room with nobody connected is kept before deletion. |
| `LOG_LEVEL` | `info` (prod) / `debug` | `debug`, `info`, `warn` or `error`. |

**Frontend** (Vercel):

| Variable | Purpose |
|---|---|
| `DPT_SERVER_URL` | Public URL of the game server, e.g. `https://dont-press-that-server.onrender.com`. The build command writes it into `js/env.js`. |

The server needs no secrets: there are no API keys or databases. If you add any later,
keep them in environment variables, never in the repo.

## Deployment

The frontend and the backend deploy separately. Vercel serverless functions can't hold
long-lived WebSocket connections, so the Socket.IO server runs on Render as a normal,
always-on Node web service.

### 1. Backend on Render
1. Push the repo to GitHub.
2. In Render, choose **New → Blueprint** and select the repo. Render reads `render.yaml`.
   - Manual alternative: **New → Web Service**, runtime Node, build `npm ci --omit=dev`, start `node server/index.js`, health check path `/health`.
3. Set `CORS_ORIGINS` to your Vercel URL (add preview domains too if you want them to work).
4. Deploy, then check `https://<your-service>.onrender.com/health`. It should return `{"status":"ok",…}`.

### 2. Frontend on Vercel
1. Import the same repo in Vercel. `vercel.json` sets the build command (`node scripts/write-env.mjs`), skips `npm install` and serves the project root.
2. Add the environment variable `DPT_SERVER_URL=https://<your-service>.onrender.com`.
3. Deploy. `.vercelignore` keeps server code and tests out of the static upload.

If you change the Vercel domain, update `CORS_ORIGINS` on Render.

## How multiplayer works

- **Authoritative server.** For every round the server generates the challenge and keeps the answer key, then sends only the public spec. It stamps the start time and deadline on its own clock. Players send raw answers; the server validates, scores, removes lives and eliminates players.
- **Anti-cheat rules.** Each player gets one answer per round, checked against a server-generated round id. Answers that arrive before the start or after that player's deadline (plus 350 ms grace for latency) are refused. Extra fields such as a self-reported score are ignored. For reaction timing, the client's measurement is used, but it can never be more than the measured latency (capped at 300 ms) faster than what the server saw.
- **Synchronisation.** Clients estimate the server clock offset from several pings. Every countdown, signal and timer runs on that shared clock, so all players see the same moments.
- **Reconnection.** Each seat has a secret token, kept in `sessionStorage`. After a reload or dropped connection, the client rejoins the same seat with its score and lives, and the server sends a snapshot of the current round. A second tab with the same seat takes over and the old one is told. A disconnected player simply times out on rounds; the round doesn't wait for them.
- **Host controls.** Only the host can pick the mode, start the match (needs at least 2 connected players, all ready) or remove players. A removed player can't rejoin with the same seat. If the host leaves, the oldest remaining player becomes host. If the host only drops, the move happens after `HOST_GRACE_MS`.

### Game modes

| Mode | Rules |
|---|---|
| **Classic Battle** | Everyone plays the same 15 levels at once. Correct = tier points + speed bonus; wrong = −1 life; 0 lives = knocked out (spectate). Highest score wins. |
| **Last One Standing** | 3 lives each. 0 lives = eliminated and moved to spectator mode. After level 15 comes overtime: random hard levels that keep getting harder, capped at 30 rounds. Last survivor wins. |
| **Chaos Battle** | Classic scoring, plus each player gets a random personal modifier most rounds: **Mirror** (layout flipped), **Fake Orders** (a fake order flashes up), **Short Fuse** (that player's own timer is shorter) or **Static** (glitch and shake). Modifiers only change what that player sees, plus their own deadline for Short Fuse. Validation always uses the shared answer key. |

## Levels

| # | Tier | Level | Mechanic |
|---|---|---|---|
| 1 | Easy | Forbidden Button | Press anything except red |
| 2 | Easy | Color Confusion | Press blue |
| 3 | Easy | Patience Test | Wait for green |
| 4 | Easy | Color Confusion | Anything except yellow |
| 5 | Easy | Reflex Check | Press green now |
| 6 | Medium | Mind Trick | Press the button whose word doesn't match its colour |
| 7 | Medium | Patience Test | Ignore the decoy GO, wait for the real signal |
| 8 | Medium | Color Confusion | Anything but red |
| 9 | Medium | Reflex Check | Press blue now |
| 10 | Medium | Restraint Test | Don't press anything |
| 11 | Hard | **Memory Trap** | Repeat a flashed colour sequence (longer at higher difficulty) |
| 12 | Hard | **Reverse Psychology** | Two buttons; do the opposite of the (twisted) instruction |
| 13 | Hard | **Lightning Reflex** | Random-timed GO, with a fake-out flicker; up to +150 reaction bonus |
| 14 | Hard | **Fake Alert** | Tiles pop up around a grid; only the red "ALERT" tile is real |
| 15 | Extreme | **Final Chaos** | Memory + forwards/backwards rule + GO gate with decoys + distractions |

Scoring: Easy 100, Medium 150, Hard 200, Extreme 300 points, plus the original speed
bonus of 10 points per second left on the clock. Lightning Reflex replaces the speed
bonus with a reaction bonus.

### Adding a level
1. **Same mechanic, new content:** add an entry to `LEVELS` in `shared/levels.js`. Nothing else changes.
2. **New mechanic:** write a challenge module in `shared/challenges/` with `generate`, `validate`, `timeout` and `solution` (the contract is documented in `shared/challenges/common.js`), then register it in `shared/challenges/index.js`. If its spec needs a new kind of UI, add a renderer in `js/challenges/` and register it in `js/challenges/index.js`. Neither game engine needs editing.

## Background music and sound effects

The original controller (`js/music.js`) is unchanged. It owns a single `Audio` element for
the life of the page, so music carries on across every screen, including the lobby and
mid-match. The mute choice persists in `localStorage` (`dpt-music-muted`). Music is purely
local to each player: the server never sends or triggers it.

Sound effects are now in their own module (`js/sfx.js`) with their own speaker toggle in
the top bar (`dpt-sfx-muted`). They cover countdown ticks, GO, correct, mistake,
elimination, difficulty-up, victory and defeat, all made with Web Audio on a single shared
`AudioContext`.

### Adding music tracks
1. Get English-language MP3s whose licence allows use in a publicly hosted web game (royalty-free or Creative Commons libraries, or tracks you own). No commercial songs are bundled.
2. Save them as `assets/music/track-01.mp3` … `track-05.mp3`. Any subset works; missing numbers are skipped.
3. To use other names or more tracks, edit the `PLAYLIST` array at the top of `js/music.js`.
4. Add any attribution the licence requires to the game's credits.

## Known limitations

- **Rooms live in memory.** A server restart or redeploy ends every room. Running more than one server instance would need a shared store (for example Redis with the Socket.IO Redis adapter).
- **Free hosting sleeps.** Render's free plan sleeps the server after inactivity. The first visitor can wait up to about a minute; the UI shows a "waking up" message.
- **The screen reveals the answer.** For visual challenges, whatever is on screen shows the answer (the blue button is blue), so a modified client could auto-play. The server prevents score forgery, late or duplicate answers and impossible timing. It can't stop a bot that reads the screen.
- **Timing depends on the network.** Signal rounds allow 60 ms of server-side early tolerance and 350 ms of deadline grace. Players on very slow connections are at a small disadvantage in speed bonuses.
- **Kicks are lobby-only.** The host can remove players only in the lobby. Players who disconnect mid-match keep their seat but time out on each round until they return.
