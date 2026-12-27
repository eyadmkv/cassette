# Design system

Aluminium, smoked plastic, paper label. The cassette is the most detailed thing on screen; the navigation and the panels around it stay quiet enough to read.

## Colour

Every colour is a variable in the token blocks at the top of `src/styles.css`. The theme is `data-theme` on `<html>`: set in `index.html` before first paint, changed by `src/lib/theme.ts`. A new panel that uses these names gets both themes.

| Variable | Light | Dark | Where it goes |
|---|---|---|---|
| --color-canvas | #C5C9CC | #1B1E21 | Application background |
| --color-surface | #E9EBEC | #272B2F | Panels and inputs |
| --color-surface-inset | #959CA3 | #0F1113 | Recessed surfaces |
| --color-ink | #15171A | #E9EBEC | Text, and pressed controls |
| --color-on-ink | #FFFFFF | #15171A | Text on an ink background |
| --color-text-secondary | #3D434A | #C0C7CD | Supporting text |
| --color-border | #9AA0A6 | #4B5259 | Borders and separators |
| --color-accent | #C8321F | #D53F2B | Primary action |
| --color-accent-hover | #A82716 | #B02C1B | Its hover |
| --color-accent-text | #A82716 | #FF8F7C | Accent used as text |
| --paper | #F7F8F8 | #D6DADC | Label paper; `LABEL_PAPER` in `palette.ts` must match |
| --paper-ink | #15171A | #15171A | Print on paper |
| --case, --case-ink | #15171A, #E9EBEC | #0D0F11, #E9EBEC | The dark shell around Search |
| --key-*, --deck-key-*, --tray-* | aluminium | black-faced | Keys and their tray |
| --board-*, --wood-*, --lip-*, --front-* | oak | the same oak at 60% | The shelf |
| --shade, --shine, --wash | channels | channels | Shadow, caught light and translucent panels: `rgb(var(--shade) / .3)` |

The first block (`--gloss`, `--tape-*`, `--flight-*`, `--shell-*`, `--readout`) is the same in both themes. Tapes use only that block, so a theme never changes a cover's colours.

The cassette's tape window and reel detail keep fixed colours, matching the SVG in `src/Cassette.tsx`; its label is `--paper`. Its shell, bands and the deck's accent are sampled from the playing cover.

No screen gets a palette of its own. The exceptions are colours taken from a cover: the deck's, and each shelf label's. A new semantic colour goes into the root variables and gets a line in this table.

## Type

Archivo, one variable font. It covers a wide range of weights, so hierarchy comes from the font I already ship rather than from three families.

- Heavy for the cassette title and page headings.
- Medium for navigation, buttons and collection names.
- Regular for paragraphs and detail text.
- Tabular numerals for times and progress.

The licence sits at `src/assets/fonts/OFL.txt`.

## Space

A compact desktop layout, drawn at 1280 × 800 and usable down to 900 × 640.

Padding, gaps and control sizes follow a 4 px rhythm. The gaps between tapes are the exception: they are uneven on purpose, like a real collection. At the reference size the Now Playing controls are all in view.

The header holds the brand, the navigation and the connection state. Pages centre their main region and give collection grids and detail layouts the width they need.

## The cassette

Shell and edge highlight, printed label, the red and blue bands, tape window, two reels, tape path, screws and the lower shell.

Title and artist stay live text. Decorative parts of the SVG are hidden from assistive technology so the deck is not read out twice.

## Controls

Real buttons, with a focus state you can see and a disabled state that says the player is not available.

Play and pause are the primary action. Previous, next, shuffle and repeat are secondary. The timeline and the volume are native range inputs.

How a control looks is never the only thing that says what it does. It has a name and a label.

## Motion

The reels turn while the player reports playback, on a 2.2 second linear cycle. Buttons and screen changes get short transitions. Nothing decorative animates for its own sake.

On the shelf, tapes settle once on load, a pulled tape comes forward in about 200ms and goes back in about 220ms, and a tape sent to the deck travels there in one move. A track change on the deck takes about 700ms.

Under `prefers-reduced-motion` the rotation stops and the inessential transitions come out. A side change on Album detail rotates the cover briefly, then settles; it is silent. The active side is confirmed from playback, not from a click. The other side groups sit slightly recessed.

## Shelf settings

The saved-album label intensity uses three separate contrast-directed lightness steps, not a single mix toward paper: Low uses 35% of the sampled saturation and shifts lightness 0.06 toward stronger text contrast; Medium uses 68% and shifts 0.03; High keeps the full sampled saturation with no extra shift. Contrast is checked after adjustment and stays at or above 4.5:1. These settings live in the existing Settings screen. Reduced motion follows the operating system, with no in-app toggle.

The fixed choices are tape size or zoom, label layout or typography, manual colours, animation toggle or scroll speed, crossfade/gapless/EQ, and library folders. Each would either break the visual identity or belong to a different system. A future candidate belongs here only if it changes how the shelf reads or how the gesture lands.

## Accessibility

- Contrast that holds up on metal and on dark plastic.
- A focus indicator everywhere.
- Every primary action reachable from the keyboard.
- A name on every icon-only control.
- Progress updates that assistive technology is not forced to read every frame.
- Connection and playback state in words, not only in colour or movement.
- Usable at the display scalings Windows actually uses.
