# Quality Checklist

Use this checklist when completing a feature or reviewing a release candidate.

## Product behavior

- [ ] The feature matches the PRD and the relevant screen specification.
- [ ] Every visible control performs its stated action.
- [ ] Loading, empty, disconnected, unsupported, and error states are handled.
- [ ] Asynchronous actions provide pending feedback.
- [ ] The interface reflects confirmed playback-provider state.
- [ ] Navigation does not unexpectedly reset playback.
- [ ] No planned feature is presented as implemented.

## Visual quality

- [ ] The cassette remains the main focus on Now Playing.
- [ ] Shell, label, window, reels, and tape path are aligned and legible.
- [ ] Text remains readable at normal desktop sizes.
- [ ] The layout works at the reference and minimum window sizes.
- [ ] The interface works at common Windows display-scaling settings.
- [ ] No content or controls are clipped.
- [ ] Color, typography, shadows, and motion follow the design system.

## Interaction and accessibility

- [ ] Primary tasks work with a keyboard.
- [ ] Focus is visible and follows a sensible order.
- [ ] Icon-only controls have accessible names.
- [ ] Sliders expose useful values and keyboard behavior.
- [ ] Selected navigation is conveyed semantically.
- [ ] Meaningful status changes are announced.
- [ ] State is not communicated through color or motion alone.
- [ ] Reduced-motion preferences are respected.
- [ ] Controls provide appropriate hover, focus, pressed, disabled, and pending states.

## Performance

- [ ] No dependency was added without a concrete need.
- [ ] Playback progress does not cause unnecessary full-screen renders.
- [ ] Reel animation runs only during confirmed playback.
- [ ] Polling is limited to cases where provider events are insufficient.
- [ ] Images and other assets are appropriately sized.
- [ ] The packaged Windows application has been checked.

## Security and Spotify requirements

- [ ] No Spotify password is requested or stored.
- [ ] No Spotify Client Secret is included in the application.
- [ ] Access tokens, refresh tokens, and authorization codes are not logged or committed.
- [ ] OAuth state and PKCE behavior are validated.
- [ ] Refresh tokens use appropriate OS-backed storage on Windows.
- [ ] Tauri permissions are limited to required operations.
- [ ] Spotify scopes match the features that are actually shipped.
- [ ] Current Spotify developer access and policy requirements have been reviewed.
- [ ] The implementation does not download or redistribute Spotify audio.

## Engineering and release

- [ ] TypeScript checks pass.
- [ ] ESLint passes.
- [ ] Frontend tests pass.
- [ ] Rust formatting, Clippy, and tests pass when native code changes.
- [ ] The Windows installer builds.
- [ ] Manual Windows sign-in and audio playback tests are recorded separately from CI results.
- [ ] README and documentation match the current application.
- [ ] The tested source tree matches the source tree used to build the installer.
- [ ] The installer checksum and source manifest are retained.
- [ ] No secrets or generated build artifacts are committed.
