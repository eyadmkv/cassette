# Assets

## The cassette

Drawn as SVG in `src/Cassette.tsx`: shell, label, tape window, reels, tape path, screws and the lower mechanism, each its own element where that keeps the file readable.

Title and artist are live text on the label. Anything that changes with playback stays out of the artwork.

The geometry is mine. No manufacturer's logo, printed label or product graphic is copied.

## Icons

- One style across the controls.
- The mechanical markings stay simple enough to read at a glance.
- No emoji in the interface.
- Every icon-only action has an accessible name.
- No third-party logos borrowed as navigation icons.

## Artwork

- Show the artwork Spotify returns, where the API terms allow it.
- Keep its proportions.
- Fall back to something neutral when there is none.
- Follow Spotify's current rules on attribution, display and caching.
- Nothing from Spotify goes into the repository unless its licence and distribution rights are clear.

## Type

Archivo, bundled at `src/assets/fonts/archivo-latin-var.woff2`, with its SIL Open Font License at `src/assets/fonts/OFL.txt`. The licence ships with the font in the repository and in the installer.

A second bundled font needs its source and licence recorded at the same time.

## Sound

No interface sound effects. A cassette feels physical through its switches and its reels, not through tape hiss, and a click that cannot be turned off is a click somebody has to live with.

Nothing the interface plays may be mistaken for part of the Spotify stream.

## Where things live

- `src/Cassette.tsx`: the deck, as SVG.
- `src/styles.css`: layout, materials, motion.
- `src/assets/fonts/`: the typeface and its licence.

New asset folders appear when there are assets that need one. SVGs stay readable and files get names that say what they are.
