# Interaction Specification

## General behavior

Controls should respond immediately and show whether an action is available. When a Spotify request is pending, keep the last confirmed playback state visible until the provider reports a change.

Errors should appear near the relevant screen or control and should offer a clear next step where possible.

## Playback state

| State | Player behavior | Cassette |
|---|---|---|
| Not connected | Playback controls disabled | Reels stopped |
| Connecting | Show connection progress | Reels stopped |
| Ready, no track | Show the empty player state | Blank label, reels stopped |
| Playing | Show current track and progress | Reels rotate |
| Paused | Keep current track visible | Reels stopped |
| External device active | Identify the device and offer transfer to Cassette | Follow Cassette's confirmed state |
| Error | Show the provider message | Keep the last known track where useful; stop animation |

The cassette animation follows the provider's playback state. It must not start merely because the user pressed Play.

## Transport controls

- Play and Pause send the corresponding command to the playback provider.
- Previous and Next request a track change and wait for the provider to report the result.
- Shuffle toggles the provider's shuffle state.
- Repeat cycles through Off, All, and One.
- Seek uses the current track duration and commits the selected position.
- Volume sends a value between zero and one to the provider.

Disable controls when the player is not ready. On failure, preserve the last confirmed state and display the error.

## Cassette animation

The reels rotate with a linear animation while playback is active. The two reel radii reflect the approximate amount of tape on each hub.

Keep the animation in CSS. Do not use a React render loop for individual animation frames.

When reduced motion is enabled, stop continuous reel rotation. Track and playback information must remain understandable without animation.

## Navigation

Changing screens must not reset the playback session. Use a visible selected navigation state and keep keyboard focus predictable.

Only show destinations that exist in the current application. Planned destinations belong in the roadmap until they are implemented.

## Setup and authorization

1. The user enters a Spotify Client ID on the setup screen.
2. Cassette validates the ID format and saves it locally.
3. The user opens Settings and selects Connect Spotify.
4. Cassette creates a PKCE authorization request and opens the browser.
5. The native loopback listener receives the callback.
6. Cassette validates the state and exchanges the code.
7. The app reports a connected state only after the token and player setup have succeeded.

Cancellation returns to the app without treating it as a successful connection. Callback errors and timeouts must leave the app in a recoverable state.

## Keyboard

Current shortcuts:
- Space: play or pause when focus is outside a text field and other interactive controls.
- Ctrl + Left: previous track.
- Ctrl + Right: next track.

Do not intercept these shortcuts while the user is typing or interacting with a form control.

## Accessibility

- Use native buttons and form controls.
- Give icon-only actions accessible names.
- Keep visible focus styles.
- Expose slider values to assistive technology.
- Do not announce every playback progress update.
- Communicate connection and playback state through text as well as color or animation.
- Respect reduced-motion preferences.
