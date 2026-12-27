# Interaction

## How controls behave

A control answers immediately and shows whether it can be used. While a Spotify request is in flight, the last confirmed playback state stays on screen; nothing moves because a click happened.

An error appears next to the thing it belongs to, and says what to do next where there is something to do.

## Playback state

| State | Player | Cassette |
|---|---|---|
| Not connected | Controls disabled | Reels stopped |
| Connecting | Connection progress | Reels stopped |
| Ready, nothing playing | Empty player | Blank label, reels stopped |
| Playing | Track and progress | Reels turning |
| Paused | Track stays | Reels stopped |
| Another device playing | Names the device, offers Play here instead | Follows Cassette's confirmed state |
| Error | The provider's message | Keeps the last track where that helps, animation stops |

The reels follow the provider, not the button. Pressing play does not start them; the provider reporting playback does.

## Transport

- Play and pause send their command and wait for the result.
- Previous and next ask for the change and wait for the provider to report it.
- Shuffle toggles the provider's shuffle.
- Repeat cycles Off, All, One.
- Seek uses the track's duration and commits the position you chose.
- Volume sends zero to one.

Controls are disabled when the player is not ready. On failure the last confirmed state stays and the error is shown, so the interface never shows a state nobody confirmed.

## The reels

Linear rotation while playback is confirmed. The two radii follow roughly how much tape is on each hub, so the take-up reel fills as the track runs.

The rotation is CSS, and the browser's animation API only changes its rate, so a reel never jumps. No React render loop per frame: the colour change between tracks writes CSS variables to the deck directly.

With reduced motion on, rotation stops and everything else still reads.

## Navigation

Changing screens never resets playback. The selected destination is visible, focus stays where it is predictable, and only destinations that exist are in the bar. Anything planned waits in the roadmap until it is built.

## Setup and authorization

1. You enter a Client ID on the setup screen.
2. Cassette checks the format and saves it locally.
3. In Settings you press **Connect Spotify**.
4. Cassette builds the PKCE request and opens your browser.
5. The native listener catches the callback.
6. The state is checked and the code exchanged.
7. The app says connected only once the token and the player are both up.

Cancelling comes back without pretending to be connected. A callback error or a timeout leaves the app in a state you can retry from.

## Keyboard

- Space plays or pauses, unless focus is in a text field or on another control.
- Ctrl + Left: previous.
- Ctrl + Right: next.

None of them fire while you are typing.

On the shelf:

- The shelf is one Tab stop.
- Left and Right move along the tapes, Up and Down between planks.
- Home and End go to the first and last loaded tape. Page Up and Page Down jump a screen.
- Enter or Space pulls a tape. With Play on pull On, that sends the saved album to the deck. With Pull-then-press, the pull reveals the J-card; a second Enter or the Send to deck button sends it.
- Escape puts it back.

Shelf order is Recently played by default. The recent track response ranks matching saved albums newest-first, with other saved albums left in Spotify's saved order. Artist A to Z sorts by artist, then album title. Added sorts by the date each album was saved, newest first, with undated albums last; ties and undated albums keep Spotify's saved order. Remember shelf position is On by default and keeps scroll and focused tape locally between launches; Off clears that stored position.

## Album sides

On Album detail, multiple Spotify disc numbers make sides, lettered A, B, C… by ascending disc number. A complete track list is loaded for the album the user opened before side playback is enabled. The cover starts side A; a side marker starts the tracks for that disc. The current side follows the confirmed playing track, defaulting to A when that album is not playing. Other groups are slightly recessed. A confirmed change of side triggers one short, silent flip and settle. A single-disc album or a list without disc numbers has no markers and no flip. No midpoint side is inferred.

The Library shelf remains one standard-width tape per saved album. It does not fetch track lists for every saved album to discover disc counts; on a large library that would add thousands of requests and risk rate limits.

## Accessibility

- Real buttons and real form controls.
- A name on every icon-only action.
- Focus you can see.
- Sliders that expose their value to assistive technology.
- Progress updates that are not announced every frame.
- Connection and playback state in words, not only in colour or motion.
- Reduced motion follows the operating system throughout. There is no in-app toggle.
