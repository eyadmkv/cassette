# Interaction Specification

## 1. General behavior

Cassette should feel responsive and predictable. Physical metaphors are visual language, not excuses to create controls that behave unexpectedly.

All actions must have:
- Immediate visual acknowledgement.
- A pending state for asynchronous work.
- A confirmed result from the provider.
- A readable failure state and recovery action.

Do not permanently change the interface to a requested state before the provider confirms it.

## 2. Cassette and reels

### Playback state mapping

| Provider state | Cassette appearance | Reel motion |
|---|---|---|
| Disconnected | Empty/default label | Stopped |
| Idle/no track | Empty/default label | Stopped |
| Loading/initializing | Current or placeholder label | Stopped or very subtle pending cue |
| Playing | Current track label | Continuous rotation |
| Paused | Current track label | Stopped |
| Buffering/command pending | Keep confirmed track identity | Do not claim playing until confirmed |
| Error | Keep last known track where useful | Stopped |

### Reel motion

- Reference cycle: 2.2 seconds, linear.
- Use CSS transforms for the reel rotation.
- Only animate when the cassette is visible and provider state is playing.
- Pause the animation when the app is minimized or the cassette is off-screen if practical.
- Avoid unnecessary React rerenders for each animation frame.
- Reduced-motion mode uses static reels and a text/icon playback indicator.

### Track transition

- Update the cassette label when the provider reports a new track.
- Use a short opacity or label-change transition, approximately 160–220 ms.
- Avoid the whole cassette flying, flipping, bouncing, or spinning on track change.
- Handle rapid track changes without showing stale metadata.

## 3. Playback controls

### Play / pause

1. User activates the control.
2. Button enters pending state.
3. Provider receives the command.
4. Confirmed snapshot/event updates the player and reel state.
5. On failure, preserve the last confirmed state and show a retryable explanation.

### Previous / next

- Disable when no provider/device capability is available.
- On successful track change, update the label from provider metadata.
- Do not fabricate the next track before the provider confirms it.

### Seek

- Display elapsed and total time.
- Use a keyboard-accessible slider.
- On pointer drag, show a preview position.
- Commit seek on release or accessible keyboard interaction.
- If the provider cannot seek, disable the slider and explain why.

### Volume

- Show only if the current provider can set volume.
- Use a standard accessible slider behind the visual dial treatment.
- Keyboard arrows adjust volume in reasonable increments.
- A mute action must preserve the previous non-zero level if implemented.

## 4. Navigation

- Navigation changes content without resetting playback.
- Use a clear selected state.
- Keep keyboard focus predictable after route changes.
- Do not show dead navigation items. Hide planned destinations until implemented or mark them honestly as unavailable.

## 5. Connection flow

- Connect action opens the approved authorization route.
- While external authorization is pending, show a clear waiting state.
- Cancellation returns to the previous screen without a false error.
- Token exchange failure returns to a retryable error.
- Success updates connection status only after validation.
- Reauthorization preserves local preferences and clears invalid credentials safely.

## 6. Feedback patterns

| Situation | Pattern |
|---|---|
| Immediate local action | Button pressed state |
| Async command | Pending indicator on the related control |
| Completed connection | Persistent connected status |
| Recoverable failure | Inline message + retry |
| Destructive disconnect | Confirmation dialog |
| Empty collection | Empty state with next action |
| Rate limit | Explanation and retry timing only when provided by source |

Avoid noisy toast notifications for every playback action. Prefer state directly beside the control.

## 7. Keyboard behavior

Suggested shortcuts, subject to collision review and Windows conventions:
- Space: play/pause when focus is not in a text input.
- Ctrl + Left: previous track.
- Ctrl + Right: next track.
- Ctrl + K: focus search, if search is implemented.
- Ctrl + ,: open settings, if consistent with platform expectations.

All shortcuts must be documented in Settings and must not hijack text input or assistive technology commands.

## 8. Accessibility behavior

- All controls must be real buttons, links, or form controls.
- Icon-only transport buttons require accessible names.
- Slider values must be announced meaningfully.
- Do not announce every second of playback progress to screen readers.
- Status changes should be announced only when meaningful.
- Focus-visible styling must be present.
- Reduced motion must be honored.
