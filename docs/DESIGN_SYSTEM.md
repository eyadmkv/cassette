# Design System

**System name:** Cassette  
**Version:** 0.1  
**Status:** Initial design specification. Tokens may be refined during implementation, but changes must be intentional and recorded here.

## 1. Principles

- Use semantic tokens rather than raw colors scattered through CSS.
- Let the cassette be the most expressive object. Keep application chrome quiet.
- Prefer clear hierarchy, crisp text, and controlled contrast over decorative complexity.
- Use depth to explain physical construction: shell, label, tape window, controls.
- Make all interactive components work with mouse, keyboard, and assistive technology.
- Motion communicates state and is never required to understand it.

## 2. Color foundations

**Current palette (overrides the table below):** the beige theme was rejected. Canvas is cool brushed aluminium `#C5C9CC`, ink `#15171A`, secondary text `#3D434A`, accent red `#C8321F`, label blue `#1D49B8`, smoked shell `#41464D` to `#1C1F23`. One family, Archivo, replaces the serif, sans and mono roles. Now Playing uses a top bar until other destinations exist.

### Core light theme

| Token | Value | Use |
|---|---|---|
| `--color-canvas` | `#E8DFCC` | Main app background |
| `--color-sidebar` | `#DED3BE` | Navigation surface |
| `--color-surface` | `#F0E8D8` | Primary raised surface |
| `--color-surface-raised` | `#F6F0E3` | Dialogs, popovers, elevated areas |
| `--color-surface-inset` | `#C9BEA8` | Recessed details and wells |
| `--color-ink` | `#302C26` | Primary text |
| `--color-text-secondary` | `#665E52` | Secondary text |
| `--color-text-muted` | `#827866` | Supporting labels |
| `--color-border` | `#C7BBA5` | Standard borders |
| `--color-border-strong` | `#A99C84` | Strong separators |
| `--color-accent` | `#A9573B` | Primary accent |
| `--color-accent-hover` | `#91472F` | Accent hover |
| `--color-accent-soft` | `#E5C7B3` | Selected accent surface |
| `--color-deck-body` | `#D2C6AF` | Cassette shell |
| `--color-deck-highlight` | `#F1E9D8` | Shell edge highlight |
| `--color-tape-window` | `#292C29` | Recessed window |
| `--color-metal` | `#9B927F` | Reel and mechanical details |

### Semantic colors

| Token | Value | Use |
|---|---|---|
| `--color-success` | `#426B50` | Confirmed connected/success state |
| `--color-warning` | `#98602D` | Caution or attention |
| `--color-danger` | `#A0443C` | Errors and destructive actions |
| `--color-info` | `#476B7C` | Informational state |

Semantic colors must be paired with text or an icon. Never use color alone to communicate state.

### Dark theme

Dark theme is a later milestone. Do not invert the light palette mechanically. When introduced, design it around charcoal hardware surfaces, warm off-white text, restrained rust accents, and sufficient contrast. Both themes must use the same semantic token names.

## 3. Typography

| Role | Family | Typical use |
|---|---|---|
| Display | Playfair Display or an equivalent bundled serif | Page titles, cassette track label |
| Interface | DM Sans or an equivalent bundled sans | Navigation, controls, body text |
| Readout | DM Mono or an equivalent bundled mono | Timestamps, deck labels, technical metadata |

### Type scale

| Token | Size / line height | Weight |
|---|---|---|
| `--type-display-xl` | 36 / 44 px | 500 |
| `--type-display-lg` | 30 / 38 px | 500 |
| `--type-title` | 24 / 32 px | 600 |
| `--type-heading` | 18 / 26 px | 600 |
| `--type-body` | 14 / 22 px | 400 |
| `--type-body-sm` | 12 / 18 px | 400 |
| `--type-label` | 10 / 14 px | 500 |
| `--type-micro` | 9 / 13 px | 400 |

Deck microcopy may use uppercase and letter spacing. Never apply that treatment to paragraphs or important instructions.

Fonts should be bundled or have reliable local fallbacks so the interface does not depend on a network request to render correctly.

## 4. Spacing

Use a 4 px base scale.

| Token | Value |
|---|---:|
| `--space-1` | 4 px |
| `--space-2` | 8 px |
| `--space-3` | 12 px |
| `--space-4` | 16 px |
| `--space-5` | 20 px |
| `--space-6` | 24 px |
| `--space-8` | 32 px |
| `--space-10` | 40 px |
| `--space-12` | 48 px |
| `--space-16` | 64 px |

Use consistent spacing between related controls. Avoid one-off arbitrary margins where a token fits.

## 5. Shape and depth

| Token | Value | Use |
|---|---:|---|
| `--radius-xs` | 3 px | Small labels and compact controls |
| `--radius-sm` | 5 px | Buttons and inputs |
| `--radius-md` | 8 px | Panels and cards |
| `--radius-lg` | 12 px | Cassette shell |
| `--radius-pill` | 999 px | Status dots and pill toggles |

Use three levels of depth:
1. Flat: canvas and navigation.
2. Raised: artwork, panels, and popovers.
3. Inset: cassette window, label wells, sliders, and recessed controls.

Shadows should be soft and low-opacity. Use inset borders/highlights to define material rather than stacking multiple large shadows.

## 6. Layout

- Reference desktop canvas: 1280 × 800.
- Minimum target window: 900 × 640.
- Sidebar width at desktop: approximately 216–232 px.
- Main content max width: approximately 1120 px.
- Main content horizontal padding: 32–64 px depending on window width.
- Keep the player controls visible without scrolling at the reference size.
- At narrower sizes, hide secondary details before shrinking core controls.

## 7. Components

### Buttons

**Primary transport button**
- Used for play/pause.
- Warm accent surface with clear icon.
- Large enough to be the main interaction target.
- Visible hover, focus-visible, pressed, disabled, and pending states.

**Secondary transport buttons**
- Previous and next.
- Recessed hardware-inspired treatment.
- Keep standard accessible button semantics.

**Text/action buttons**
- For navigation, settings, retry, connect, and destructive actions.
- Use standard flat UI behavior. Do not make every button look like a physical switch.

### Navigation item

- Icon plus label.
- Selected state uses an accent indicator and quiet surface.
- Focus is clearly visible.
- Selected state must be communicated semantically with `aria-current` or an equivalent pattern.

### Cassette

Anatomy:
- Outer shell.
- Inner rim/highlight.
- Printed label.
- Tape window.
- Left and right reels.
- Tape path.
- Small format and side markings.

The cassette is a visual component, not a single inaccessible image. Its dynamic text should remain available to assistive technology. Decorative reel details should be hidden from the accessibility tree.

### Progress control

- Continuous timeline with current and total time.
- Keyboard-operable slider semantics.
- Show a clear hover/focus target.
- Seeking is unavailable while the provider cannot seek; explain why when necessary.

### Status indicator

- Dot or small icon plus text.
- Connected, disconnected, loading, warning, and error variants.
- Never use a colored dot alone.

### Artwork

- Preserve source aspect ratio.
- Provide a neutral fallback when artwork is unavailable.
- Do not invent fake album artwork or imply generated imagery is official Spotify artwork.

## 8. Motion tokens

| Token | Value | Use |
|---|---:|---|
| `--motion-fast` | 120 ms | Press/focus feedback |
| `--motion-standard` | 200 ms | Small transitions |
| `--motion-slow` | 320 ms | Panel and label transitions |
| `--motion-reel-cycle` | 2.2 s linear | Reel rotation reference |

- Use ease-out for entrances and ease-in for exits.
- Reel rotation is linear and continuous only while playback is confirmed.
- Do not add spring/bounce motion to mechanical elements.
- Disable or simplify continuous motion with `prefers-reduced-motion`.

## 9. Interaction states

Every interactive component must define:
- Default.
- Hover.
- Focus-visible.
- Pressed/active.
- Disabled.
- Pending/loading where an async action exists.
- Error when applicable.

## 10. Accessibility

- Maintain WCAG 2.2 AA contrast for normal text and controls.
- Use visible focus indicators that are not color-only.
- Use semantic HTML controls and keyboard behavior.
- Minimum practical hit target: 32 × 32 CSS px for compact desktop controls; prefer 40–44 px for primary actions.
- Give icon-only controls accessible names and tooltips.
- Announce important playback and connection changes without announcing every progress tick.
- Respect Windows text scaling and reduced-motion preferences.
- Keep important controls visible at 100%, 125%, and 150% display scaling.

## 11. CSS token implementation

Define tokens in one source file such as `src/styles/tokens.css`. Components must consume semantic variables. Do not create a parallel set of ad hoc color constants in component styles.
