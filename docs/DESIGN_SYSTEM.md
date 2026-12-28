# Design system

Aluminium, smoked plastic, paper label. The cassette is the most detailed thing on screen; the navigation and the panels around it stay quiet enough to read.

## Colour

These are the variables in `src/styles.css` today.

| Variable | Value | Where it goes |
|---|---|---|
| --color-canvas | #C5C9CC | Application background |
| --color-surface | #E9EBEC | Panels and inputs |
| --color-surface-inset | #959CA3 | Recessed surfaces |
| --color-ink | #15171A | Text and dark controls |
| --color-text-secondary | #3D434A | Supporting text |
| --color-border | #9AA0A6 | Borders and separators |
| --color-accent | #C8321F | Primary action |
| --color-accent-hover | #A82716 | Its hover |
| --color-accent-text | #A5291A | The accent where it is read as words, such as sung lyrics: 5.8:1 on the surface |
| --wood | #8A4524, tinted on the deck | Shelf planks and the deck's ledge |

The cassette's label, tape window and reel detail keep fixed colours, matching the SVG in `src/Cassette.tsx`. Its shell, bands and the deck's accent are sampled from the playing cover. The accent holds 3:1, which serves bands and outlines; text uses `--color-accent-text`, the same hue taken down to 5.8:1. In the lyrics panel that leads, then upcoming lines (ink at 63%), then credits (ink at 61%), all at 4.5:1 or better.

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
