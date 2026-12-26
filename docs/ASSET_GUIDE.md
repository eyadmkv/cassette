# Asset Guide

## Cassette illustration

The main cassette is drawn in SVG in src/Cassette.tsx. Keep its shell, label, tape window, reels, tape path, and hardware details as separate SVG elements where practical.

Track title and artist are live text. Do not bake changing playback information into an image.

Use original geometry and details. Do not copy a manufacturer's logo, printed label, or distinctive product graphics.

## Icons

- Use a consistent style for application controls.
- Keep the cassette's mechanical markings simple and legible.
- Avoid emoji as production interface icons.
- Give every icon-only action an accessible name.
- Do not use third-party logos as generic navigation icons.

## Album artwork

- Display artwork returned by Spotify only where the applicable API terms permit it.
- Preserve its source aspect ratio.
- Use a neutral fallback when artwork is unavailable.
- Follow Spotify's current requirements for attribution, display, caching, and treatment of Spotify content.
- Do not commit album artwork to the repository unless its license and distribution rights are clear.

## Fonts

The interface currently uses Archivo, bundled at src/assets/fonts/archivo-latin-var.woff2. Its SIL Open Font License is included at src/assets/fonts/OFL.txt.

Keep the license notice with the font file. Record the source and license when adding another bundled font.

## Sound

The interface does not need sound effects to make the cassette feel physical. Do not add clicks, tape hiss, rewind sounds, or fake transport audio without a clear design reason and a way to disable them.

Never imply that an interface sound is part of the Spotify audio stream.

## File organization

Current visual assets live in:
- src/Cassette.tsx for the cassette SVG.
- src/styles.css for layout, materials, and animation.
- src/assets/fonts/ for the bundled typeface and its license.

Add new asset folders when the project has assets that need them. Keep SVGs readable and use descriptive filenames.
