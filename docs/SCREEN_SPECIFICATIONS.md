# Screens

What each screen is, and what it does today. Anything marked as future work is not in the navigation yet.

## The shell

A compact header: the Cassette wordmark, the five destinations, and the connection state.

Now Playing, Explore, Search, Library, Settings. Moving between them never interrupts playback.

## First run

The setup screen appears when no Client ID is saved.

It explains the job: make a Spotify app, enable the Web API, register the loopback redirect, paste the Client ID. It says plainly that no Client Secret is involved, and that the Web Playback SDK needs Premium.

A valid Client ID takes you into the application. Signing in to Spotify happens in Settings, not here.

## Now Playing

The cassette is the screen.

- Track title and artist, printed on the label.
- Two reels and the tape path between them.
- Progress through the track.
- Artwork and album detail alongside.
- Elapsed and total time.
- The playing tape's spine, on a small wooden ledge under the controls.

When the track changes, the colours move from the old cover to the new over about 700ms, the new cover fades in on the label, the spine slides across, and the title and artist leave before the new ones arrive. The reels keep turning. With reduced motion it is one plain cross-fade.

The transport is play/pause, previous, next, shuffle, repeat, seek and volume, disabled while Cassette cannot take commands.

When Spotify is playing somewhere else, the screen names that device and offers **Play here instead**.

The reels turn only while the provider reports that something is playing.

## Explore

Recently played and top tracks, when the scopes and the responses are there. Each list shows at most 20 tracks, with whole covers.

Everything shown comes from Spotify, artwork included. When there is nothing to show, the screen says so instead of showing an empty shelf.

## Search

Tracks, artists, albums, playlists.

A field, the result-type filters, sorting for the selected type, paging, and honest loading, empty and error states.

Typing is debounced, and a slow reply to an old query never overwrites a newer one.

## Library

Playlists, saved albums, followed artists, liked tracks.

Order and identity come from Spotify. The interface does not invent a track count, a release date, artwork or a description.

### The shelf

Playlists, saved albums and followed artists stand as tapes, spines out, on wooden planks against a full-width back wall, with air above them. The upper part of each spine is cropped from the cover. More load as you near the end. Liked songs stay a list.

Pulling a tape shows its J-card, with the title in full, the choice to send it to the deck, open it or put it back. The Shelf setting Play on pull defaults to On, which sends the saved album to the deck as it is pulled. Pull-then-press leaves the J-card up until Send to deck is pressed.

Shelf order defaults to Recently played. Among saved albums, recent track history ranks albums newest-first; albums not present in that response retain Spotify's saved order. Artist A to Z sorts by artist, then album title. Added sorts by the date each album was saved, newest first. Albums with no date come last, and ties and undated albums keep Spotify's saved order.

Remember shelf position defaults to On. Scroll and the nearest tape are saved locally and restored between launches; Off clears the saved position and starts at the beginning.

### The spine label

On the shelf, each tape carries a printed label with the artist, the title and SIDE A. The label takes its colour from the tape's own cover, never from a fixed neutral: no cream, beige or parchment anywhere on the shelf.

The type is white or black, whichever reads better on the sampled colour, at a contrast of at least 4.5:1. If neither clears it, the colour is darkened or lightened until one does. A greyscale cover gives a dark grey of its own, with white type. Colour intensity changes saturation and makes a separate contrast-directed lightness step per level: Low uses 35% saturation and a 0.06 step, Medium 68% and 0.03, and High 100% with no extra step. Contrast is checked after each transform; text stays at or above 4.5:1.

## Album, artist, playlist

The metadata and the items Spotify returned. Play and queue appear when the provider can do them.

On Album detail, tracks group by Spotify disc number when every track has one and the album has more than one disc. Disc groups become sides A, B, C… in ascending disc order. The cover starts side A; a side marker starts its side. The current side is open and the others sit slightly recessed. A confirmed change of side flips the cover once, then settles, with no sound. A single-disc album, or an album whose tracks have no disc numbers, keeps the existing layout with no side markers or flip. Cassette never splits a list at the midpoint because that would invent a side boundary the album did not have.

Album detail loads the selected album's track pages before enabling side playback, so a marker plays the whole disc. This paging is limited to the album the user opened. The Library shelf stays unchanged at one standard-width spine per saved album; it does not fetch every album's tracks to discover disc count, which would turn thousands of saved albums into thousands of extra requests and risk Spotify rate limits.

No editing controls while playlist write access is not there.

## Settings

The existing Settings screen has a Shelf section:

- Colour intensity: Low, Medium or High. Low uses 35% of the sampled label saturation and moves the label surface 0.06 toward stronger text contrast; Medium uses 68% and moves 0.03; High uses the sampled saturation with no extra shift. Each result keeps at least 4.5:1 contrast. The default is Medium.
- Shelf order: Recently played, Artist A to Z or Added. The default is Recently played. Recent tracks place their saved albums newest-first; saved albums not found in the recent-track response keep their original Spotify order. If recent history is unavailable, Cassette keeps that saved order and says so. Added uses the `added_at` date Spotify sends for each saved album, newest first, with undated albums last. It does not request recent history.
- Play on pull: On or Pull-then-press. On is the default. With it on, pulling a saved album sends it to the deck; with it off, the pull reveals the J-card and the user presses Send to deck.
- Remember shelf position: On or Off. On is the default and saves the scroll and nearest tape locally between launches. Off clears that saved position and starts at the beginning.

The choices are stored locally on this computer. The app honours reduced motion from the operating system; there is no in-app animation toggle.

Deliberately not settings:

- Tape size or shelf zoom: if the tapes do not fit, fix the layout rather than expose a zoom control.
- Label layout or typography: the printed label is part of the cassette's identity, not a theme surface.
- Manual colours: label colour comes from the album art; a manual picker would break that link.
- Animation toggle or scroll speed: reduced motion already follows the OS, and a speed control would change the shelf's physical feel rather than its reading or gesture.
- Crossfade, gapless playback or EQ: these are playback-engine or audio controls, not shelf choices.
- Library folders: saved albums come from Spotify, not user-managed local folders.

Future candidates belong here only if they change how the shelf reads or how the gesture lands.

Other Settings sections hold the connection state, saved Client ID, connect/cancel/reconnect/disconnect, clearing the Client ID and local session, keyboard shortcuts, update controls, and the About and licence details. Disconnect removes the local session and unregisters the player. It does not touch the Spotify subscription.

## Not built yet

A Mixtapes destination, a dark theme, a tray icon and window-state memory, Windows media transport, and a second playback engine.
