# Architecture

This document is for developers working on DON'T PRESS THAT!. It covers how the code is
split up, how a round flows from server to screen, and where to make common changes.
For setup and deployment, see [README.md](README.md).

## Overview

```text
 Browser (Vercel, static)                      Game server (Render, Node 22)
 ─────────────────────────                     ─────────────────────────────
 index.html + css/ + js/                       server/index.js → app.js (Express 5)
   app.js          screens, difficulty UI        socket.js      events, rate limits, payload checks
   multiplayer/    socket client, controller     RoomManager    rooms, host, difficulty, solo runs
   round.js        draws one round               GameSession    authoritative engine
   challenges/     renderers by spec.ui          security/      rate limits, signed unlock tokens
   music.js sfx.js audio
            │                                              │
            └────────────── shared/ (ES modules) ──────────┘
              difficulties · levels · challenges · scoring · modes · modifiers · protocol · rng
```

The `shared/` folder holds plain ES modules that both sides load. The browser imports them
to display text and to call `solution()` for reveals. The server imports them to generate,
check and score rounds. **The server runs every rule that affects results.** The client
never decides lives, score, whether an answer is correct, or a deadline.

## Difficulty system

- `shared/difficulties.js` is the single configuration: id, name, number of levels, lives, seconds per level, base points, music context.
- `shared/levels/{easy,avg,mentalist}.js` hold the level data. `shared/levels.js` freezes them into `LEVEL_SETS`. On load it throws if a set's length doesn't match the configured `levels`.
- `GameSession` reads the room's difficulty once, when the match starts. Lives, the level plan, points and the survival cap come from there. Mid-match changes are refused.

## Round lifecycle

1. **Build.** `buildRound(level, {rng, ramp, memory})` calls the challenge's `generate()` with the difficulty's `timeLimitMs`.
2. **Verify.** `verifyRound()` checks:
   - the duration equals the difficulty's seconds;
   - there is an answer window of at least 2.5 s;
   - `solve()` validates as correct and `timeout()` does not, or the reverse for "do nothing" rounds;
   - exactly one entry in `candidates()` (every answer the UI allows) is correct.

   A round that fails any check is regenerated, up to 25 attempts, and an error is raised after that. The unit tests and a 400-seed fuzz run cover every level.
3. **Send.** The server broadcasts the public `spec` (never the `key`) with the round id, `startsAt`, `answerAt`, `deadline` and `timeLimitMs`, all on the server's clock.
4. **Play.** `js/round.js` picks a renderer by `spec.ui` and runs the timer on the estimated server clock. It submits the raw answer once.
5. **Judge.** `GameSession` checks the round id, that it is the player's only answer, and the timing window (with 350 ms of grace). It then calls `validate()` and scores with `pointsFor()`. A wrong answer or a timeout costs a life.
6. **Reveal.** All players get the solution, each player's result, `lifeLost` and the updated standings.

### Challenge contract (`shared/challenges/common.js`)

| Function | Purpose |
|---|---|
| `generate(ctx)` | → `{spec, key, durationMs, minWindowMs, remember?}` |
| `validate(ctx)` | Judges one submission against the key |
| `timeout(ctx)` | Result when the player does nothing |
| `solution(ctx)` | Human-readable answer for the reveal |
| `solve(ctx)` | The correct `{submission, atMs}`, or `null` if doing nothing is correct |
| `candidates(ctx)` | Every submission the UI can produce, so uniqueness can be proven |

17 types are registered:
- choice, signal, sequence, opposite, alerts;
- oddone, count;
- logic, conditional, combine;
- pattern, numseq;
- recall, vault, symbolmap;
- stroop, switch.

### Memory across rounds

`generate()` may return `remember`, which is merged into `GameSession.memory` for the rest
of the match. MENTALIST level 3 has `plantVault`: it shows a 4-digit code in a banner and
stores it. Level 8 (`vault`) asks for that code. A one-level practice run of the vault
level never saw the code, so it shows the code first.

## Solo runs

Solo runs use the multiplayer engine with a single player:
- `solo:start` creates a private, unjoinable room in `SOLO_MODE` (classic rules) and replies with an ack, then starts the game on the next tick.
- When the player reaches a new level, the server emits `solo:unlock` with a fresh token: `base64url(JSON{v,p})` plus an HMAC-SHA256 signature made with `UNLOCK_SECRET`.
- A full run always starts at level 1. A practice run plays one level, and only if the token proves that level was reached.
- Solo rooms are deleted silently when the run ends. They count toward `MAX_ROOMS` and are rate-limited by `SOLO_STARTS_PER_MINUTE`.

## Multiplayer

- **Room state** includes `difficulty`. `room:difficulty` is host-only and lobby-only, and the change is broadcast to everyone.
- **Modes** (`shared/modes.js`) decide lives, elimination and ranking. Last One Standing adds overtime rounds from the difficulty's last five levels, with a growing `ramp`.
- **Chaos modifiers** (`shared/modifiers.js`) only change what one player sees, plus that player's own Short Fuse deadline:
  - Fake orders and static wait for `answerAt`, so memory phases stay readable.
  - Mirror reverses only the order of the answer options, so it never mirrors stage content.
  - Short Fuse always leaves at least 2.5 s after answers open.
- **Reconnection, host migration and kicks** are unchanged from Phase 2. The round snapshot now includes difficulty and `maxLives`.

## Frontend

- `js/app.js` handles screen routing. It renders the difficulty cards and the level grid, where locked levels are disabled, and stores the last chosen difficulty in `dpt-difficulty`. It also sets the music context.
- `js/multiplayer/index.js` is one controller for solo and multiplayer. It handles sockets, the lobby, the match, results, and the unlock token in `localStorage` (`dpt-unlocks`).
- `js/challenges/*` are the renderers: `choice`, `signal`, `sequence`, `alerts`, `question` and `switch`. `question` covers every multiple-choice brain challenge, with timed stages and a "watch" phase before the options appear. Tokens (shapes, words, glyphs, rule lists) are built with `textContent` only.
- `css/styles.css`: the Phase 03 section at the end adds difficulty colours, cards, tokens, life-loss and reveal animations, breakpoints at 620 px and 360 px, and `prefers-reduced-motion`.

## Music (`js/music.js`)

There is one `HTMLAudioElement` for the life of the page. The app calls
`setMusicContext("menu" | "easy" | "avg" | "mentalist")`, and the manager maps the context
to a playlist:
- If the new context uses the same playlist, the music continues.
- Otherwise the current track fades out before the next one loads, so two tracks never overlap.
- The context changes when the countdown starts. Results keep the gameplay context, and only leaving to a menu screen switches back.

A missing file only silences its own context and is retried after 60 s. The old controller
failed for good after five 404s for files that never existed: assets/music/track-01..05.

## Tests

| Suite | What it covers |
|---|---|
| `tests/unit` | Config counts, fairness of every level over 60 seeds (solvable, unique, timeout), legacy rules, scoring, unlock tokens, sanitising, rate limits, rankings |
| `tests/integration` | A real server with socket.io-client covering 3 modes × 3 difficulties, 2 and 8 players, lives and game over, timeouts, duplicate and late answers, reconnection, host migration, kicks, solo unlocks and forged tokens |
| `tests/e2e` | Headless Chrome covering full solo runs at every difficulty, game over and practice, music transitions and mute, multiplayer flows, widths 320–768 px and reduced motion |
