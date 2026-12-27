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

Pulling a tape shows its J-card, with the title in full and the choice to send it to the deck, open it or put it back.

### The spine label

On the shelf, each tape carries a printed label with the artist, the title and SIDE A. The label takes its colour from the tape's own cover, never from a fixed neutral: no cream, beige or parchment anywhere on the shelf.

The type is white or black, whichever reads better on the sampled colour, at a contrast of at least 4.5:1. If neither clears it, the colour is darkened or lightened until one does. A greyscale cover gives a dark grey of its own, with white type.

## Album, artist, playlist

The metadata and the items Spotify returned. Play and queue appear when the provider can do them.

No editing controls while playlist write access is not there.

## Settings

- Connection state.
- The saved Client ID.
- Connect, cancel, reconnect, disconnect.
- Clearing the Client ID and the local session.
- The keyboard shortcuts.
- Checking for an update, installing it and restarting.
- About and licence.

Disconnect removes the local session and unregisters the player. It does not touch your Spotify subscription.

## Not built yet

A Mixtapes destination, a dark theme, a tray icon and window-state memory, Windows media transport, and a second playback engine.
