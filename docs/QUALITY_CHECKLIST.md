# Quality checklist

Run through this before calling a feature finished, and again before a release candidate.

## Does it behave

- [ ] It does what the PRD and the screen spec say it does.
- [ ] Every control on screen does what it looks like it does.
- [ ] Loading, empty, disconnected, unsupported and error states all exist.
- [ ] Anything asynchronous shows that it is working.
- [ ] The interface shows confirmed provider state, not the state a click implied.
- [ ] Changing screens does not reset playback.
- [ ] Nothing planned is presented as built.

## Does it look right

- [ ] The cassette is still the centre of Now Playing.
- [ ] Shell, label, window, reels and tape path line up and read clearly.
- [ ] Text is readable at normal desktop sizes.
- [ ] The layout holds at the reference and minimum window sizes.
- [ ] It holds at the display scalings Windows actually uses.
- [ ] Nothing is clipped.
- [ ] Colour, type, shadow and motion follow the design system.

## Can everyone use it

- [ ] Primary tasks work from the keyboard.
- [ ] Focus is visible and in a sensible order.
- [ ] Icon-only controls have names.
- [ ] Sliders expose values and answer the keyboard.
- [ ] The selected destination is announced, not just coloured.
- [ ] Status changes that matter are announced.
- [ ] Nothing relies on colour or motion alone.
- [ ] Reduced motion is respected.
- [ ] Controls have hover, focus, pressed, disabled and pending states.

## Does it stay cheap

- [ ] No dependency without a concrete need.
- [ ] Playback progress does not re-render the whole window.
- [ ] Reels animate only during confirmed playback.
- [ ] Polling happens only where events cannot do the job.
- [ ] Images are sized for where they are drawn.
- [ ] The packaged Windows build has been looked at, not only the dev server.

## Spotify and security

- [ ] No Spotify password is asked for or stored.
- [ ] No Client Secret anywhere in the app.
- [ ] Tokens and authorization codes never reach a log or a commit.
- [ ] OAuth state and PKCE are checked, not assumed.
- [ ] The refresh token uses DPAPI on Windows.
- [ ] Tauri permissions stay at the operations the app uses.
- [ ] Scopes match features that actually ship.
- [ ] The current access tier and Developer Policy have been read again.
- [ ] Nothing downloads or redistributes Spotify audio.

## Engineering and release

- [ ] Typecheck passes.
- [ ] ESLint passes.
- [ ] Frontend tests pass.
- [ ] Rust formatting, Clippy and tests pass when native code changed.
- [ ] The Windows installer builds.
- [ ] Windows sign-in and audio results are recorded as manual tests, separate from CI.
- [ ] README and docs match the build.
- [ ] The tree the installer was built from is the tree that was reviewed.
- [ ] The checksum and the source manifest are kept.
- [ ] No secrets and no build output are committed.
