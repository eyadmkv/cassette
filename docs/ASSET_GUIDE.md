# Asset Guide

## 1. General rule

Every asset must serve the product's analog identity, communicate state, or improve usability. Avoid decorative clutter.

## 2. Cassette artwork

Prefer an original SVG/CSS construction for the main cassette:
- Shell shape and thickness.
- Inner rim and edge highlights.
- Label and label markings.
- Recessed tape window.
- Reels, hubs, tape path, and fasteners.
- Subtle contact shadow.

Keep geometry in a reusable component. Do not bake dynamic track text into a raster image.

## 3. Icons

- Use one consistent icon family for normal application controls.
- Use original simple geometry for custom cassette/deck indicators.
- Avoid emoji as production interface icons.
- Every icon-only action needs an accessible name.
- Do not use third-party logos as generic navigation icons.

## 4. Album artwork

- Display artwork only when returned by a permitted provider endpoint.
- Preserve its aspect ratio and avoid modifying it.
- Provide an original neutral fallback for missing artwork.
- Follow Spotify's current requirements for attribution, display, caching, and treatment of Spotify Content.
- Do not package album images in the repository unless their license and distribution rights are clear.

## 5. Fonts

Prefer local/bundled font files with clear licenses. Record the font family, source, license, and included files when adding a font.

Do not rely on a remote font request for the primary rendering path.

## 6. Sound

Cassette does not need UI sound effects to feel tactile. Do not add clicks, tape hiss, rewind sounds, or fake transport audio unless they are explicitly designed, optional, subtle, and can be disabled.

Never imply that a UI sound is coming from the actual Spotify audio stream.

## 7. File organization

Suggested locations:
- `src/assets/brand/`
- `src/assets/cassette/`
- `src/assets/icons/`
- `src/assets/fonts/`

Keep SVGs optimized and readable. Use descriptive filenames.
