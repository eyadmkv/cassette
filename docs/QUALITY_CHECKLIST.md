# Quality Checklist

Use this checklist before marking a feature complete or preparing a release.

## Product behavior

- [ ] The feature matches the PRD and screen specification.
- [ ] Every visible control has a real implemented action.
- [ ] Demo behavior is clearly labelled and cannot be mistaken for Spotify playback.
- [ ] Loading, empty, disconnected, unsupported, and error states are handled.
- [ ] Async actions show pending feedback.
- [ ] The UI reflects confirmed provider state.
- [ ] Navigation does not unexpectedly reset playback.

## Visual quality

- [ ] The cassette is the main visual focus on Now Playing.
- [ ] Cassette proportions, label, window, reels, and tape path look intentional.
- [ ] Text remains readable at normal desktop size.
- [ ] The layout works at 1280 × 800 and 900 × 640.
- [ ] The UI works at 100%, 125%, and 150% Windows scaling.
- [ ] No horizontal overflow or clipped controls.
- [ ] Shadows, textures, borders, and motion remain restrained.
- [ ] Design tokens are used consistently.
- [ ] No generic template layout or unnecessary card nesting.

## Interaction and accessibility

- [ ] All primary flows work with a keyboard.
- [ ] Focus is visible and ordered logically.
- [ ] Icon-only buttons have accessible names.
- [ ] Sliders expose values and keyboard control.
- [ ] Selected navigation is conveyed semantically.
- [ ] Meaningful state changes are announced.
- [ ] Playback state is not communicated through color or motion alone.
- [ ] Reduced-motion preference is respected.
- [ ] Controls have hover, focus, pressed, disabled, and pending states as applicable.

## Performance

- [ ] No unnecessary dependency was added.
- [ ] No React render loop is driven by animation frames.
- [ ] Reel animation runs only while playback is active and visible.
- [ ] No unnecessary rapid polling.
- [ ] Large assets are appropriately sized.
- [ ] The packaged Windows app is checked, not only the browser preview.

## Security and Spotify compliance

- [ ] No Spotify password is requested or stored.
- [ ] No Client Secret is shipped.
- [ ] No access or refresh token is logged or committed.
- [ ] OAuth state and PKCE behavior are validated.
- [ ] Tokens use an appropriate secure storage mechanism.
- [ ] Tauri permissions are minimal.
- [ ] Spotify scopes are limited to shipped functionality.
- [ ] Current Spotify terms, developer tier, and SDK requirements have been reviewed.
- [ ] The implementation does not download or redistribute Spotify audio.

## Engineering

- [ ] TypeScript build passes.
- [ ] Rust formatting passes.
- [ ] Rust checks pass when Rust code changed.
- [ ] Tests cover non-trivial behavior.
- [ ] No stale TODOs or misleading comments remain.
- [ ] README and docs match the implementation.
- [ ] No secrets or generated build artifacts are committed.
