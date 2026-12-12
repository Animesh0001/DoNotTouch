# DON'T PRESS THAT! — Phase 1

A responsive, modular browser-game frontend for the RED ALERT edition.

## What's included
- Responsive landing page and RED ALERT visual identity
- Fully playable solo training mode (10 rounds, timer, scoring, lives, result screen)
- Multiplayer create/join lobby interface scaffold
- Sound toggle using lightweight Web Audio tones
- No framework or build step required

## Run locally
Because the JavaScript uses ES modules, serve the folder through a local HTTP server.

### Python
```bash
python -m http.server 8000
```
Then open http://localhost:8000

### Node (if you have `serve`)
```bash
npx serve .
```

## Deploy
This is a static site in Phase 1. Upload the folder to any static host, or deploy it to Vercel / Netlify / GitHub Pages. No build command is required; set the output directory to the project root.

## Project structure
```text
dont-press-that-phase1/
├── index.html
├── css/
│   └── styles.css
├── js/
│   ├── app.js
│   ├── game.js
│   ├── music.js        # background music controller (independent of game.js)
│   └── questions.js
├── assets/
│   └── music/          # drop track-01.mp3 … track-05.mp3 here
└── README.md
```

## Phase 1 scope and multiplayer note
Solo mode is playable end-to-end. The multiplayer lobby is a frontend preview only: room creation and joining intentionally show a Phase 2 notice. Real multiplayer requires a server-authoritative Node.js + Socket.IO backend, room state, synchronized round timers, and validation of player actions.

## Next phase
1. Add Node.js + Express + Socket.IO server.
2. Implement room creation/joining and host controls.
3. Synchronize rounds and timers across clients.
4. Add multiplayer scoring, reconnect handling, and server-side anti-cheat validation.

## Background music
A randomized playlist plays quietly (25% volume) behind every screen. It is driven by `js/music.js`, a self-contained module that owns a single HTML5 `Audio` element, so switching between the home screen, solo game, multiplayer lobby and results never restarts the current song.

- **Starts** on the visitor's first intentional interaction (click, tap or key press anywhere), as browsers block audible autoplay before that.
- **Random order**: picks a random track, plays the next random one when it ends, and never repeats the same track back-to-back when more than one is available.
- **Music button** (top-right): click/tap or Enter/Space to mute or unmute with a short fade. A red pulsing note means playing, a slashed grey note means muted, a dashed outline means no playable tracks were found. The mute choice is remembered in `localStorage` (`dpt-music-muted`).
- **Pauses** while the tab is in the background and resumes the same track on return.
- **Fails gracefully**: missing, corrupt or unsupported files are skipped (one `[music]` note in the console each); if none can play, the button shows the unavailable state and the game carries on.
- Muting music does not touch the game's sound effects in `js/game.js`.

### Adding music tracks
1. Get English-language MP3s whose licence allows use in a publicly hosted web game (royalty-free / Creative Commons libraries, or tracks you own). No commercial songs are bundled.
2. Save them as `assets/music/track-01.mp3` … `track-05.mp3`. Any subset works; missing numbers are skipped.
3. To use different names or more than five tracks, edit the `PLAYLIST` array at the top of `js/music.js`.
4. Add any attribution the licence requires to the game's credits.

Tip: keep files around 128–192 kbps; they stream on demand (`preload="none"`), so large files only cost bandwidth when played.
