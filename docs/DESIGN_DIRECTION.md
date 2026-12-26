# Design Direction

## Concept

Cassette is a Windows music player whose main screen takes its visual cues from a physical cassette deck. The cassette is the focal point: a smoked shell, a paper label, a tape window, two reels, and a small set of transport controls.

The interface should have the clarity of a desktop application and the character of a piece of audio hardware. The details should support the object and the current playback state.

## Visual language

The current direction is an aluminium hi-fi deck.

- Cool brushed aluminium for the application background.
- Smoked charcoal plastic for the cassette shell and recessed areas.
- An off-white label with strong, clean typography.
- Red and blue label bands as the main graphic accents.
- Warm amber readouts for small metadata where needed.

The current implementation uses these principal colors:

| Element | Color |
|---|---|
| App background | #C5C9CC |
| Main surface | #E9EBEC |
| Inset surface | #959CA3 |
| Main text | #15171A |
| Secondary text | #3D434A |
| Red accent | #C8321F |
| Blue label band | #1D49B8 |
| Cassette shell | #41464D to #1C1F23 |
| Cassette label | #F7F8F8 |
| Tape window | #292C29 |

## Cassette construction

The main cassette is drawn as SVG. It is built from separate shapes for the outer shell, label, window, reels, tape path, screws, and lower mechanism.

Keep track title and artist as live text. Do not bake them into a raster asset. The reel geometry should make the tape look plausible as it moves from one hub to the other.

Album artwork belongs in the supporting track information and library views. Keep its original proportions and use a neutral fallback when Spotify does not return artwork.

## Typography

The application currently uses Archivo, bundled locally as a variable WOFF2 font. It is used throughout the interface, including the cassette label and small readouts.

Keep typography compact and clear. Use weight, size, and spacing to establish hierarchy instead of adding several typefaces. Preserve the bundled font's OFL notice.

## Layout

- Reference window: 1280 × 800.
- Minimum design target: 900 × 640.
- Keep the cassette and transport controls visible together.
- Use the top navigation for Now Playing, Explore, Search, Library, and Settings.
- Let library and detail pages use the available width for artwork and track lists.
- At narrower widths, reduce secondary information before shrinking the cassette or clipping controls.

## Motion

Reel rotation is tied to confirmed playback state. Paused or disconnected playback leaves the reels still. Track changes update the printed label with a short transition.

Keep interface transitions brief. Avoid motion that does not communicate an action or state. Respect the reduced-motion preference by disabling continuous reel rotation and non-essential transitions.

## Design constraints

- Keep the cassette recognizable at normal desktop sizes.
- Use physical details to explain the object, not to obscure controls.
- Maintain keyboard focus indicators and accessible names.
- Keep text readable against metallic and dark surfaces.
- Create original cassette geometry and branding. Do not reproduce a manufacturer's distinctive product design or logos.
