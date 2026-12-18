# DON'T PRESS THAT! — Red Alert Edition

A browser party game of reflexes and mind tricks. Play a solo run at one of three
difficulties, or open a private room for 2–8 friends with real-time multiplayer. A Node.js
and Socket.IO server generates every challenge, runs the clock and does all the scoring,
both solo and in multiplayer, so players can't fake their results.

- **Three difficulties:** EASY AS FUCK, TOUGH LUCK and MENTALIST. Each has its own level set, lives, timer and points.
- **Solo:** a run always starts at level 1. Levels you've reached unlock and can be replayed one at a time as practice.
- **Multiplayer:** private rooms with 6-character codes, a lobby where the host picks the mode and difficulty, three game modes, reconnection and a winner screen.
- **Frontend:** plain HTML, CSS and ES modules, with no framework or bundler, deployed as a static site.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit together. See [AUDIO_LICENSES.md](AUDIO_LICENSES.md) for the music files and the state of their licences.

## Difficulties

The configuration lives in `shared/difficulties.js`. The server is the only side that applies it.

| | EASY AS FUCK | TOUGH LUCK | MENTALIST |
|---|---|---|---|
| Levels | 10 | 12 | 15 |
| Lives | 3 | 3 | 2 |
| Time per level | 15 s | 12 s | 15 s |
| Points per correct answer | 100 | 150 | 250 |
| Music | Vanity (damhall) | Horror Tension | Bass Trap (redoctopus) |

Speed bonus: 10 points per second left on the clock. The Lightning Decoy level replaces it
with a reaction bonus of up to 150 points.

### Levels

**EASY AS FUCK**: simple observation and single rules.

| # | Level | Mechanic |
|---|---|---|
| 1 | Forbidden Button | Press anything except the forbidden colour |
| 2 | Patience Test | Press only once the button turns green |
| 3 | Odd One Out | One shape differs from the rest |
| 4 | Colour Check | Find the blue button (the order shuffles) |
| 5 | Number Rule | Exactly one tile matches a single rule |
| 6 | Triple Avoid | Three colours are banned; press the safe one |
| 7 | Look-alikes | One character only looks the same (O/0, l/1 …) |
| 8 | What Comes Next | Continue a repeating colour pattern |
| 9 | Restraint Test | Don't press anything |
| 10 | Memory Flash | Repeat a 3-colour sequence |

**TOUGH LUCK**: two-step reasoning, colour/word conflict, reverse instructions and short-term memory.

| # | Level | Mechanic |
|---|---|---|
| 1 | Double Rule | One tile satisfies two conditions |
| 2 | Mind Trick | Press the button whose word doesn't match its colour |
| 3 | Ink Not Word | Stroop: answer the ink colour |
| 4 | Rule Switch | The frame colour decides which YES/NO question to answer |
| 5 | Memory Trap | Repeat a 4-colour sequence |
| 6 | Reverse Psychology | Do the opposite of the instruction |
| 7 | Number Sequence | Next number in a sequence |
| 8 | If / Else | Follow two IF rules top to bottom |
| 9 | Recall the Order | Which word was shown in position N? |
| 10 | Fake Alert | Only the red ALERT tile is real |
| 11 | Count & Hide | Count shapes in a picture that disappears |
| 12 | Clue Chain | Combine two clues to find the one tile |

**MENTALIST**: multi-step logic, hidden rules, delayed recall and memory across rounds.

| # | Level | Mechanic |
|---|---|---|
| 1 | Triple Rule | One tile meets three conditions |
| 2 | Symbol Math | Symbols stand for numbers; solve the sum |
| 3 | Deceptive Ink | Stroop with wrongly painted buttons. **Also shows a vault code to remember.** |
| 4 | Backwards Memory | Repeat a 5-colour sequence last-first |
| 5 | Pattern Prediction | Two interleaved cycles (colour and shape) |
| 6 | Nested Conditions | Three IF rules with AND/OR |
| 7 | Attention Switch | Rule switching with three frame rules |
| 8 | Vault Recall | Enter the code shown five levels earlier |
| 9 | Lightning Decoy | Random-timed GO with a fake-out flicker |
| 10 | Sequence Breaker | Harder number sequences (recurrences, interleaving) |
| 11 | Clue Chain+ | Three clues, hidden before the tiles appear |
| 12 | Order After | Which word came right after word X? |
| 13 | Count Flash | Count shapes matching shape AND colour, shown briefly |
| 14 | Reversal Logic | Logic tiles where "biggest" and "smallest" swap |
| 15 | Final Chaos | Memory + forwards/backwards rule + GO gate with decoys |

**Exactly one correct answer.** Each round is checked before it leaves the server
(`verifyRound` in `shared/levels.js`). The intended solution must validate, the timeout
must fail (unless doing nothing is the answer), and exactly one of all the possible answers
may be correct. If a generated round fails, it is regenerated, up to 25 times. Puzzles that
could have two readings (number sequences, logic grids, clue chains) are rejected while
being generated: for example, a number sequence is only used when every rule that fits it
predicts the same next number. The unit tests run every level over 60 seeds.

### Adding a level
1. **Same mechanic, new content:** add an entry to `shared/levels/<difficulty>.js` and update `levels` in `shared/difficulties.js`. A test fails if the two don't match.
2. **New mechanic:** write a challenge module in `shared/challenges/`. It must have `generate`, `validate`, `timeout`, `solution`, `solve` and `candidates`; the contract is in `shared/challenges/common.js`. Register it in `shared/challenges/index.js`. If it needs a new kind of UI, add a renderer in `js/challenges/` and register it in `js/challenges/index.js`.

## Game modes (multiplayer)

The host picks a mode and a difficulty in the lobby, and every player sees both. Each mode
works at each difficulty. Every match starts at level 1 of the chosen difficulty.

| Mode | Rules |
|---|---|
| **Classic Battle** | Everyone plays the difficulty's level set at once. A correct answer scores points plus a speed bonus. A wrong answer costs a life, and at 0 lives the player is knocked out and spectates. Highest score wins. |
| **Last One Standing** | Players lose lives the same way and are eliminated at 0. After the last level comes overtime: random levels from the difficulty's last five, getting harder, capped at the level count + 15 rounds. The last survivor wins. |
| **Chaos Battle** | Classic scoring, plus a random personal modifier most rounds: **Mirror** (the order of the answer options is flipped), **Fake Orders**, **Short Fuse** (a shorter personal timer that always leaves at least 2.5 s after answers open) or **Static** (glitch and shake). Fake orders and static only start once answers open, so they can't hide a memory phase. Answers are always checked against the shared answer key. |

## Project structure

```text
├── index.html               # all screens (home, difficulty, game, multiplayer, lobby, winner, results)
├── css/styles.css           # RED ALERT styles (Phase 03 section at the end: difficulty, mobile, motion)
├── js/                      # browser code (renders only; never decides results)
│   ├── app.js               # screen routing, difficulty cards and level grid, music context
│   ├── round.js             # runs one round on screen: renderer, synced timer, chaos visuals
│   ├── challenges/          # renderers keyed by spec.ui: choice, signal, sequence, alerts, question, switch
│   ├── multiplayer/         # net.js (socket + clock sync), index.js (solo + MP controller), views.js
│   ├── ui/hud.js            # level strip, lives, progress, overlays, stamps
│   ├── music.js             # background music manager (one Audio element)
│   ├── sfx.js               # sound effects (Web Audio, separate toggle)
│   └── config.js  env.js    # game-server URL (env.js is generated at deploy time)
├── shared/                  # rules used by BOTH browser and server
│   ├── difficulties.js      # levels / lives / seconds / points per difficulty
│   ├── levels.js            # level sets, buildRound + verifyRound
│   ├── levels/              # easy.js, avg.js, mentalist.js (level data)
│   ├── challenges/          # 17 challenge types (generate / validate / solve / candidates …)
│   └── scoring.js  modes.js  modifiers.js  protocol.js  rng.js
├── server/                  # Node.js + Express + Socket.IO (deployed to Render)
│   ├── socket.js            # event wiring, rate limits, payload checks
│   ├── rooms/RoomManager.js # rooms, host controls, difficulty, solo runs, reconnection
│   ├── game/GameSession.js  # authoritative match engine (solo and multiplayer)
│   └── security/            # rateLimit.js, unlock.js (signed solo unlock tokens)
├── assets/audio/            # menu/ and difficulty/ music (see AUDIO_LICENSES.md)
├── tests/                   # unit/, integration/ (real server), e2e/ (headless Chrome)
└── scripts/                 # write-env.mjs (Vercel build), check-syntax.mjs
```

## Local development

Requires Node.js 20 or newer.

```bash
npm install
npm run dev          # game server + frontend on http://localhost:3001 (auto-restarts on change)
```

Open http://localhost:3001. **Solo needs the game server too**, because solo runs are
server-side rooms with a single player. To test multiplayer, open several tabs; each tab
is its own player.

### Checks

```bash
npm run lint         # ESLint
npm run check        # parses every JS file (no bundler, so this is the "build" check)
npm test             # unit + integration tests (~2 minutes)
npm run test:e2e     # browser tests in installed Google Chrome (~10 minutes)
npm run test:e2e -- responsive   # only scenarios whose name contains "responsive"
```

The E2E suite needs Google Chrome installed and saves screenshots to `test-results/`.

## Environment variables

**Game server** (Render, or `.env` locally; see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Port to listen on (Render sets it automatically). |
| `CORS_ORIGINS` | *(empty)* | Comma-separated browser origins allowed to connect, e.g. `https://dont-press-that.vercel.app`. **Required in production.** |
| `UNLOCK_SECRET` | *random at startup* | 16+ character secret that signs solo level-unlock tokens. **Set it in production**: without it, players' unlocked levels are forgotten on every restart. The Render blueprint generates one. |
| `CORS_ALLOW_LOCALHOST` | `true` outside production | Also allow any `http://localhost:*` origin. |
| `TRUST_PROXY` | `true` in production | Read the client IP from `X-Forwarded-For` (one hop) for rate limiting. |
| `SERVE_STATIC` | `true` outside production | Serve the frontend from the game server. |
| `MAX_ROOMS` | `500` | Maximum rooms (solo runs included) at once. |
| `MAX_CONNECTIONS_PER_IP` | `24` | Maximum simultaneous sockets from one IP. |
| `ROOM_CREATES_PER_MINUTE` | `10` | Room-creation limit per IP. |
| `SOLO_STARTS_PER_MINUTE` | `30` | Solo-run start limit per IP. |
| `LOBBY_GRACE_MS` | `30000` | How long a disconnected player keeps their lobby seat. |
| `HOST_GRACE_MS` | `10000` | How long a disconnected host has before host moves to another player. |
| `EMPTY_ROOM_TTL_MS` | `120000` | How long an empty room is kept. |
| `LOG_LEVEL` | `info` (prod) / `debug` | `debug`, `info`, `warn` or `error`. |

**Frontend** (Vercel):

| Variable | Purpose |
|---|---|
| `DPT_SERVER_URL` | Public URL of the game server, e.g. `https://dont-press-that-server.onrender.com`. The build writes it into `js/env.js`. |

`UNLOCK_SECRET` is the only secret. Keep it in the host's environment settings, never in
the repo. To generate one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

## Deployment

The frontend and the backend deploy separately. Vercel serverless functions can't hold
long-lived WebSocket connections, so the Socket.IO server runs on Render as an always-on
Node web service.

### 1. Backend on Render
1. Push the repo to GitHub.
2. In Render, choose **New → Blueprint** and select the repo. Render reads `render.yaml`, which also generates `UNLOCK_SECRET` once.
   - **Existing service created before this update:** the blueprint only adds new variables when synced. Either sync the blueprint, or add `UNLOCK_SECRET` by hand under *Environment*.
   - Manual alternative: **New → Web Service**, runtime Node, build `npm ci --omit=dev`, start `node server/index.js`, health check path `/health`. Then set `UNLOCK_SECRET` yourself.
3. Set `CORS_ORIGINS` to your Vercel URL.
4. Deploy, then check `https://<your-service>.onrender.com/health`.

### 2. Frontend on Vercel
1. Import the same repo in Vercel. `vercel.json` sets the build command and serves the project root.
2. Set `DPT_SERVER_URL=https://<your-service>.onrender.com`.
3. Deploy. `.vercelignore` keeps server code and tests out of the static upload. The music in `assets/audio/` is uploaded with the site.

If the Vercel domain changes, update `CORS_ORIGINS` on Render.

## How the server stays in charge

- **Difficulty.** The client sends only a difficulty *id* (and, for solo practice, a level number and its unlock token). The server sets lives, the level plan, deadlines and points from `shared/difficulties.js`. Invalid ids are refused with `INVALID_DIFFICULTY`.
- **Rounds.** The server generates each challenge, checks that it has exactly one answer, keeps the answer key and sends only the public spec. It also sends the server-clock start, the moment answers open, and the deadline.
- **Answers.** One answer per player per round, matched to the round id. Answers that arrive early or late (past the deadline plus 350 ms grace) are refused. Extra fields such as a self-reported score are ignored. A client-measured reaction time can never be more than the measured latency (capped at 300 ms) faster than what the server saw.
- **Solo progress.** When a player reaches a level, the server sends an HMAC-signed unlock token, which the browser keeps in `localStorage`. Practice runs are only allowed for levels the token proves were reached. Forged or edited tokens count as "level 1 only" (`LEVEL_LOCKED`).
- **Reconnection, host migration, kicks.** These work as before. The difficulty is part of the room state, so a reconnecting player gets it back with the snapshot. Only the host can change the difficulty, and only in the lobby.

## Audio

- **Music** (`js/music.js`) uses a single persistent `Audio` element. The menu loops Suspense Tension Background; Easy, TOUGH LUCK, and Mentalist each loop their dedicated track. A match switches to the selected difficulty when gameplay starts, and returning to the menu switches back. Switches fade out first, so two tracks never play together. The default volume is 25%, and the mute setting persists (`dpt-music-muted`). A first valid interaction unlocks playback if autoplay is blocked.
- **Sound effects** (`js/sfx.js`) are separate: they use Web Audio and have their own toggle (`dpt-sfx-muted`).
- **Missing files:** `assets/audio/menu/suspense-tension-background.mp3` and `assets/audio/difficulty/avg/horror-tension.mp3` must be supplied. See `assets/audio/menu/README.txt` and [AUDIO_LICENSES.md](AUDIO_LICENSES.md). The dedicated assignments are configured, but those two contexts remain silent until their actual MP3s are added.
- **Diagnosing silence:** open the browser console and look for `[music] MISSING FILE: …` warnings. Each one names the exact path, what the server answered and which screens are affected. Vercel answers a missing file with the HTML page (`200 text/html`) instead of a 404, so check the Content-Type, not just the status: each supplied MP3 must return `audio/mpeg` at its configured path.

## Known limitations

- **Rooms live in memory.** A restart or redeploy ends every room and solo run. Running more than one instance would need a shared store (for example Redis with the Socket.IO adapter).
- **Free hosting sleeps.** Render's free plan sleeps after inactivity. Solo now needs the server, so the first solo start after a sleep can take up to about a minute. The difficulty screen shows a note while it waits.
- **The screen reveals the answer.** A modified client could read the screen and auto-play. The server prevents score forgery, late or duplicate answers and impossible timing, but it can't stop a bot that reads the screen.
- **Unlock tokens live in the browser.** Clearing site data resets solo unlocks. Rotating `UNLOCK_SECRET` also resets everyone's unlocks.
- **Kicks are lobby-only.** Players who disconnect mid-match keep their seat and time out on each round until they return.
