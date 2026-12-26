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

The cassette keeps its own fixed colours for shell, label, tape window and reel detail, matching the SVG in `src/Cassette.tsx`.

No screen gets a palette of its own. A new semantic colour goes into the root variables and gets a line in this table.

## Type

Archivo, one variable font. It covers a wide range of weights, so hierarchy comes from the font I already ship rather than from three families.

- Heavy for the cassette title and page headings.
- Medium for navigation, buttons and collection names.
- Regular for paragraphs and detail text.
- Tabular numerals for times and progress.

The licence sits at `src/assets/fonts/OFL.txt`.

## Space

A compact desktop layout, drawn at 1280 × 800 and usable down to 900 × 640.

Padding, gaps and control sizes follow a 4 px rhythm. At the reference size the Now Playing controls are all in view.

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

Under `prefers-reduced-motion` the rotation stops and the inessential transitions come out.

## Accessibility

- Contrast that holds up on metal and on dark plastic.
- A focus indicator everywhere.
- Every primary action reachable from the keyboard.
- A name on every icon-only control.
- Progress updates that assistive technology is not forced to read every frame.
- Connection and playback state in words, not only in colour or movement.
- Usable at the display scalings Windows actually uses.
