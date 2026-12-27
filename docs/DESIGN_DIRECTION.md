# Design direction

## The idea

The main screen is a cassette deck. Not a picture of one: a cassette with a smoked shell, a paper label, a tape window, two reels, and a small row of transport controls underneath.

It should read as a piece of audio hardware that happens to live on a desktop, which means the character comes from the object and the clarity comes from the software. Every detail either describes the object or describes what is playing.

## What it looks like

An aluminium hi-fi deck.

- Cool brushed aluminium behind everything.
- Smoked charcoal plastic for the shell and the recessed areas.
- An off-white label with clean, strong type.
- Red and blue bands on the label as the only real graphic accent.
- Warm amber for the small readouts.
- Wood, with visible grain, for the planks the tapes stand on.

The colours in the build:

| Element | Colour |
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

## How the cassette is built

As SVG, in separate pieces: shell, label, window, reels, tape path, screws, and the mechanism at the bottom.

Title and artist stay live text on the label, never baked into an image, because they change with every track. The reels are sized so the tape looks like it is moving from one hub to the other as it plays.

Album artwork belongs with the track information and in the library, keeps its proportions, and falls back to something neutral when Spotify has none.

## Type

Archivo, bundled locally as a variable WOFF2 and used everywhere, the label and the small readouts included. Its OFL notice ships with it, in the repository and in the installer.

Hierarchy comes from weight, size and spacing. One typeface, used with discipline, is the whole system.

## Space

- Reference window: 1280 × 800.
- Minimum: 900 × 640.
- The cassette and the transport controls stay visible together.
- Top navigation: Now Playing, Explore, Search, Library, Settings.
- Library and detail pages take the width they are given.
- When it gets narrow, secondary information goes before the cassette shrinks or a control is clipped.

## Motion

The reels turn because playback is confirmed. Paused or disconnected, they are still. A track change carries the deck's colours, cover and title to the next one without a cut.

Transitions stay brief and each one means something. With reduced motion on, continuous rotation stops and the rest of the interface still makes sense.

## Lines I do not cross

- The cassette has to be recognisable at normal desktop sizes.
- Physical detail explains the object; it never hides a control.
- Focus stays visible and every icon-only control has a name.
- Text stays readable on metal and on dark plastic.
- The geometry and the branding are original. Cassette decks in general are the reference; no manufacturer's product or logo is reproduced.
