# Design Direction

## 1. Creative brief

Design Cassette as a modern Windows music application whose visual language comes from the physical cassette deck. The central object should feel designed, proportioned, and tangible. The surrounding software should be calm and understated.

The desired result is nostalgic without looking dated, detailed without looking cluttered, and tactile without sacrificing usability.

## 2. The visual idea

The Now Playing screen is organized around a large cassette object:
- A molded shell with believable thickness and a restrained edge highlight.
- A printed paper label with track title, artist, side, and small-format details.
- A recessed tape window with two reels and visible tape.
- A small number of physical-style transport controls.
- A separate, quiet information area for album art, album details, and connection state.

The cassette should occupy the visual centre of the screen. It should be large enough to reward attention but leave space for the playback information and controls.

## 3. Material language

**Superseded:** the warm ivory, beige and serif direction was rejected. Use the aluminium hi-fi palette in the Design System.

Use a limited material palette:
- Warm ivory and aged paper for the main surface and tape label.
- Muted beige and warm grey for the cassette shell.
- Charcoal for the tape window and recessed details.
- Rust or faded burnt orange for the main action and selected states.
- Soft olive/green can appear sparingly in status details.

Surface treatments should be restrained:
- Layered fills to suggest molded plastic.
- Thin inset borders and small edge highlights.
- Soft contact shadows rather than large floating shadows.
- Paper label texture only if it remains subtle at normal scale.
- Slightly imperfect printed alignment may add character, but typography must stay crisp.

Avoid generic glass panels, excessive blur, glossy gradients, random grain overlays, heavy drop shadows, skeuomorphic knobs that obscure their function, and neon synthwave colors.

## 4. Layout and hierarchy

### Application shell
- Persistent left navigation with a simple brand mark and primary destinations.
- Main content canvas with a small breadcrumb or contextual heading.
- Connection and account status placed predictably.
- Avoid stacking cards inside cards.

### Now Playing
1. Quiet top bar.
2. Page title and short context.
3. Large cassette deck.
4. Transport controls and progress.
5. Supporting track information and artwork.
6. Optional queue or next-up area only when it adds value.

### Library
Use a readable collection layout with artwork and editorial spacing. Avoid copying Spotify's exact layout. The user's playlists should be recognizable as mixtapes where appropriate, while retaining their real identity and order.

## 5. Typography

Use a deliberate three-role system:
- **Display/editorial:** a warm serif such as Playfair Display or a comparable locally bundled family for large track titles and page headings.
- **Interface:** a highly readable sans-serif such as DM Sans for navigation, controls, and body text.
- **Machine/readout:** a monospaced face such as DM Mono for deck markings, timestamps, format labels, and small metadata.

Do not use the display face for long paragraphs or dense controls. Avoid using mono for normal body copy.

Prefer bundled fonts for predictable rendering and offline availability. If external font loading is temporarily used during prototyping, provide local/system fallbacks and do not block first paint.

## 6. Density and proportion

- Start from a 1280 × 800 desktop canvas.
- Support a minimum app window of 900 × 640.
- Keep primary controls visible without scrolling at the target size.
- At narrow widths, reduce side information before shrinking the cassette beyond legibility.
- Never let the reel animation or decorative artwork push core controls below the fold.

## 7. Motion character

Motion should be quiet and mechanical:
- Reels rotate continuously only during confirmed playback.
- Paused reels stop cleanly.
- Track changes update the label with a short, restrained transition.
- Buttons have concise press feedback.
- Screen navigation should be subtle and quick.
- No bounce-heavy motion, elastic overshoot, parallax, or looping decoration unrelated to playback.

Respect `prefers-reduced-motion`. In reduced-motion mode, remove continuous rotation and use a static playback indicator.

## 8. Originality and references

Use physical cassette decks as a broad reference for materials, proportions, labels, and transport concepts. Create original artwork, branding, cassette geometry, and controls. Do not trace a manufacturer's distinctive industrial design, logo, typography, or product graphics.

## 9. Quality bar

The result should look like a considered desktop product that could plausibly ship. Every small detail must support hierarchy, state, usability, or material realism. If an effect exists only to make a screenshot look busy, remove it.
