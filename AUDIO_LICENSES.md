# Audio licences

This file records every music file the game references, where it came from, and what is
actually known about its licence. **Nothing here is described as licensed unless that was
checked.** Open questions are listed as such.

Sound effects (`js/sfx.js`) are generated in code with the Web Audio API. They use no audio
files and need no licence.

## Summary

| Context | File | In repo? | Licence status |
|---|---|---|---|
| Main menu | `assets/audio/menu/suspense-tension-background.mp3` | **No (missing)** | Cannot verify until the exact MP3/source is supplied |
| EASY AS FUCK | `assets/audio/difficulty/damhall-vanity-647858.mp3` | Yes | Matching Pixabay track page identifies Pixabay Content License; Content ID registered |
| TOUGH LUCK | `assets/audio/difficulty/avg/horror-tension.mp3` | **No (missing)** | Cannot verify until the exact MP3/source is supplied |
| MENTALIST | `assets/audio/difficulty/redoctopus-bass-trap-648338.mp3` | Yes | Matching Pixabay track page identifies Pixabay Content License; Content ID registered |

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
The matching track pages were re-checked on 2026-12-14: [Vanity by DamHall](https://pixabay.com/music/rock-vanity-647858/) and [Bass Trap by RedOctopus](https://pixabay.com/music/trap-bass-trap-648338/). Both identify the Pixabay Content License and show Content ID registration. Keep the supplied-file source evidence with the project.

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

1. **Two requested MP3s are missing.** Provide the exact files `assets/audio/menu/suspense-tension-background.mp3` and `assets/audio/difficulty/avg/horror-tension.mp3`. A title alone does not identify a recording; search results contain multiple "Horror Tension" tracks. Include each track's source page URL and download evidence so its license can be checked, then record its size and SHA-256 here.
2. **Release checks:** re-check the [Pixabay Content License](https://pixabay.com/service/license/) before release. The two existing Pixabay tracks show Content ID registration, which may result in automated claims on video or stream captures even when the use is licensed.

## Redistribution note

The Pixabay licence doesn't allow distributing the tracks as standalone files. Shipping them
inside the game, as `assets/audio/` on the deployed site, is use within a larger work.
However, a **public** source repository also makes the raw MP3s downloadable on their own.
If the repository is or becomes public, consider one of these:
- keep the audio out of git, for example by adding it only to the deployment;
- make the repository private;
- confirm with Pixabay's full licence terms that this is acceptable.
