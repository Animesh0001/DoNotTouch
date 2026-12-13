# Audio licences

This file records every music file the game references, where it came from, and what is
actually known about its licence. **Nothing here is described as licensed unless that was
checked.** Open questions are listed as such.

Sound effects (`js/sfx.js`) are generated in code with the Web Audio API. They use no audio
files and need no licence.

## Summary

| Context | File | In repo? | Licence status |
|---|---|---|---|
| Menu playlist | `assets/audio/menu/suspense-tension-background.mp3` | **No (missing)** | Not checked: the file has not been supplied |
| Menu playlist | `assets/audio/menu/horror-tension.mp3` | **No (missing)** | Not checked: the file has not been supplied |
| EASY AS FUCK | `assets/audio/difficulty/damhall-vanity-647858.mp3` | Yes | Probably Pixabay Content License (see "Open questions") |
| AVG | none, plays the menu playlist as a temporary fallback | n/a | n/a |
| MENTALIST | `assets/audio/difficulty/redoctopus-bass-trap-648338.mp3` | Yes | Probably Pixabay Content License (see "Open questions") |

## Pixabay Content License: what was checked

The summary at https://pixabay.com/service/license-summary/ was read during development.
It says:

- Content can be used free of charge.
- Attribution is not required.
- Content can be modified.
- **Not allowed:** redistributing the content on its own, as a standalone file.
- Some content may include third-party rights.
- **Content ID:** some Pixabay music is registered with YouTube Content ID or similar systems. A video or stream of the game could get an automated claim. Pixabay explains how to clear such claims.

Only the points above were recorded. Read the full licence at
https://pixabay.com/service/license/ for the exact terms, such as the rules on commercial
use and endorsement. Licences can change, so re-check before release and record the date.
The summary was read on 2026-12-13.

## Files in the repository

### EASY AS FUCK: "Vanity" by damhall
- File: `assets/audio/difficulty/damhall-vanity-647858.mp3`
- Size: 4,658,573 bytes
- SHA-256: `7983552e1fdd82cefe4aedef449298612c204e43d17f59bd06cbeb6fcbb47cd7`
- Source: supplied by the project owner (copied unchanged from their Downloads folder).

### MENTALIST: "Bass Trap" by redoctopus
- File: `assets/audio/difficulty/redoctopus-bass-trap-648338.mp3`
- Size: 4,109,374 bytes
- SHA-256: `ecae878788dc3e9785e35a6fc32c5c224cc2cd73a30e5341d7c69c4937c1e5f3`
- Source: supplied by the project owner (copied unchanged from their Downloads folder).

## Open questions (must be resolved by the project owner)

1. **Individual track pages were not checked.** Both supplied files use Pixabay's download naming pattern (`author-title-id.mp3`), so they almost certainly came from Pixabay under the Pixabay Content License. However, their Pixabay pages could not be opened during development because Pixabay blocks automated access. That means the author, title, page URL and licence for each track have **not** been individually confirmed. To close this:
   - open each track's page on pixabay.com, for example by searching for the numeric id 647858 or 648338;
   - check that the author and title match and that the page shows the Pixabay Content License;
   - add the page URL and the date to the sections above.
2. **The menu tracks are missing.** Pixabay's "Suspense Tension Background" and "Horror Tension" were requested for the menu playlist but could not be downloaded, for the same reason. Several Pixabay tracks share those titles, so the exact track (author and id) has to be chosen by the project owner. Then:
   - save the files as `assets/audio/menu/suspense-tension-background.mp3` and `assets/audio/menu/horror-tension.mp3`;
   - add a section above for each with its author, page URL, size and SHA-256.

   Until then the menu (and AVG, see below) play no music. Everything else works normally.
3. **AVG has no track.** AVG plays the menu playlist (`CONTEXT_PLAYLIST.avg = "menu"`, `AVG_USES_FALLBACK` in `js/music.js`) rather than borrowing another difficulty's track. To give AVG its own track:
   - add the file under `assets/audio/difficulty/`;
   - add an `avg` entry to `TRACKS` and `PLAYLISTS`;
   - set `CONTEXT_PLAYLIST.avg = "avg"`;
   - record its licence here.

## Redistribution note

The Pixabay licence doesn't allow distributing the tracks as standalone files. Shipping them
inside the game, as `assets/audio/` on the deployed site, is use within a larger work.
However, a **public** source repository also makes the raw MP3s downloadable on their own.
If the repository is or becomes public, consider one of these:
- keep the audio out of git, for example by adding it only to the deployment;
- make the repository private;
- confirm with Pixabay's full licence terms that this is acceptable.
