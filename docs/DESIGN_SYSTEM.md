# Design System

The current interface uses an aluminium, smoked-plastic, and paper-label palette. The cassette is the most detailed part of the application; navigation and supporting panels should remain easy to read.

## Color

The following semantic variables are currently defined in src/styles.css.

| Variable | Value | Use |
|---|---|---|
| --color-canvas | #C5C9CC | Main application background |
| --color-surface | #E9EBEC | Panels and inputs |
| --color-surface-inset | #959CA3 | Recessed surfaces |
| --color-ink | #15171A | Primary text and dark controls |
| --color-text-secondary | #3D434A | Supporting text |
| --color-border | #9AA0A6 | Borders and separators |
| --color-accent | #C8321F | Primary action |
| --color-accent-hover | #A82716 | Hover state |

The cassette uses additional fixed colors for its shell, label, tape window, and reel details. Keep those colors consistent with the SVG in src/Cassette.tsx.

Do not add a second palette for individual screens. When a new semantic color is needed, define it in the root variables and document its use here.

## Typography

Archivo is the bundled interface typeface. The variable font supports a range of weights and widths, so the application can create hierarchy without loading separate display, body, and mono families.

Use:
- Heavy weights for the cassette title and page headings.
- Medium weights for navigation, buttons, and collection names.
- Regular weights for paragraphs and supporting details.
- Tabular numerals for timestamps and playback values.

The font license is included at src/assets/fonts/OFL.txt.

## Spacing and layout

The current interface uses a compact desktop layout with a reference size of 1280 × 800 and a minimum target of 900 × 640.

Use a consistent 4 px spacing rhythm. Prefer multiples of 4 for padding, gaps, and control dimensions. Keep the Now Playing controls in view at the reference size.

The header contains the brand, navigation, and connection state. Content pages use a centered main region with enough width for collection grids and detail layouts.

## Cassette component

The cassette consists of:
- Outer shell and edge highlight.
- Printed label.
- Red and blue label bands.
- Tape window.
- Left and right reels.
- Tape path and mechanical details.
- Small screws and lower shell details.

Track title and artist remain live text. Decorative parts of the SVG should not create duplicate screen-reader content.

## Controls

Buttons should use standard button semantics, have a visible focus state, and provide a clear disabled state when the player is unavailable.

The play/pause control is the primary transport action. Previous, next, shuffle, and repeat use secondary controls. The timeline and volume use native range inputs.

Do not make visual treatment the only way to communicate a control's purpose. Use accessible names and meaningful labels.

## Motion

The cassette reels rotate while the player reports active playback. The animation uses a linear cycle of approximately 2.2 seconds.

Use short transitions for button feedback and screen changes. Do not animate decorative details continuously. Under prefers-reduced-motion, stop reel rotation and remove non-essential transitions.

## Accessibility

- Maintain readable contrast for text, labels, and controls.
- Keep a visible focus indicator.
- Ensure all primary actions work with a keyboard.
- Give icon-only controls accessible names.
- Do not announce every playback-progress update to assistive technology.
- Do not use color or animation as the only indicator of connection or playback state.
- Keep the interface usable at common Windows display-scaling settings.
