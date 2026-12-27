# Dark theme plan

Written before implementation, against `aed5bd61`. Line numbers refer to that commit.

## 1. How theming works today

- `src/styles.css:12-16` defines eight colours; only `styles.css`, `deck.css`, `shelf.css` and `explore.css` rules read them. The brief says only `styles.css` does; in fact all four consume some, and `explore.css` has no literal colours at all.
- `styles.css`, `deck.css` and `shelf.css` also hardcode about 235 literals.
- The deck is painted at runtime: `src/useTrackTransition.ts:16-28` writes accent, shell and wood variables onto the deck element from `src/lib/palette.ts`.
- `src/Cassette.tsx`, `src/VolumeKnob.tsx` and `src/lib/flight.ts` draw SVG with fixed colours.
- Nothing chooses a theme. `index.html:6` is fixed.

## 2. Files touched

| File | Why |
|---|---|
| `src/styles.css` | Token blocks, literals moved. Awkward: `--color-ink` is both text and a background under white text. |
| `src/deck.css` | Literals moved. |
| `src/shelf.css` | Literals moved. Awkward: wood must darken, tapes must not. |
| `src/explore.css` | Black Spotify logo gets a paper chip in dark. |
| `index.html` | Decides the theme before first paint. |
| `src/lib/theme.ts` (new) | Preference, resolved theme, OS listener. |
| `src/lib/palette.ts` | `LABEL_PAPER` and `DECK_STRIP` per theme. |
| `src/useTrackTransition.ts` | Re-derive the deck's colours when the theme changes. |
| `src/Cassette.tsx`, `src/lib/flight.ts` | Label paper and strip read tokens, so they match the palette's references. |
| `src/Settings.tsx` | System, Light, Dark. |
| `docs/DESIGN_SYSTEM.md` | Token table. |

## 3. Tokens

Light values are today's exact values. The full list is the token block in `src/styles.css`; these carry the design:

| Token | Light | Dark |
|---|---|---|
| `--color-canvas` | #c5c9cc | #1b1e21 |
| `--color-surface` | #e9ebec | #272b2f |
| `--color-surface-inset` | #959ca3 | #0f1113 |
| `--color-ink` | #15171a | #e9ebec |
| `--color-on-ink` | #fff | #15171a |
| `--color-text-secondary` | #3d434a | #c0c7cd |
| `--color-border` | #9aa0a6 | #4b5259 |
| `--color-accent` | #c8321f | #d53f2b |
| `--color-accent-hover` | #a82716 | #b02c1b |
| `--color-accent-text` | #a82716 | #ff8f7c |
| `--paper` / `--paper-ink` | #f7f8f8 / #15171a | #d6dadc / #15171a |
| `--strip-base` (reference `DECK_STRIP`) | #1c1f23 (#2b2f35) | #14171a (#1f2327) |
| `--case` / `--case-ink` | #15171a / #e9ebec | #0d0f11 / #e9ebec |
| `--key-top` / `--key-face` | #f4f5f6 / #c2c7cb | #464c52 / #33383d |
| `--shine` (channels, caught light) | 255 255 255 | 92 100 108 |
| `--wash` (channels, translucent panels) | 255 255 255 | 60 66 72 |
| `--shade` (channels, shadow) | 0 0 0 | 0 0 0 |
| board and plank wood | today's | about 60% of today's brightness |

Tape shells, gloss, readouts and header stripes are one constant block, the same in both themes.

## 4. Where the theme is decided

A blocking inline script in `<head>` reads `cassette.theme`, resolves System with `matchMedia`, and sets `data-theme` on `<html>` before the stylesheet applies. Tauri adds the hash of inline scripts to its CSP at build time. `theme.ts` owns changes after that.

## 5. Not touched

Shelf structure, spine geometry, perspective, the `--far` filter, motion, playback, `src/lib/soloist/`, `src/lib/spotify/`, Rust. Changing the filter would shift every tape's artwork colour.

## Review questions

1. **Second axis?** Yes, a small one. The root names stay for interface surfaces, and materials (paper, key, tray, board, case) get their own, because paper stays light in dark while surfaces do not.
2. **No flash?** The inline script above. An effect or the module script runs too late.
3. **Does the shelf break?** The filter chain (`shelf.css:144`) and spine images are fine: they apply to the tape only. These would fight: `.ledge-caption` (`deck.css:75`) and `.s-shell` (`styles.css`) use surface or ink as fixed light or dark; `.shelf-back` and `.plank` highlights glow if left at full white; the timeline fill uses the deep accent, which vanishes on a dark groove.
4. **Palette without threading?** `paletteFromSamples` defaults its theme argument to the document's current theme. Spine colours do not depend on theme, so tapes do not re-render.
5. **Tests?** No literal colours outside the token blocks; dark defines every light token; WCAG pairs read from the real CSS; accent floor for every hue in both themes; the inline script and `theme.ts` agree.
