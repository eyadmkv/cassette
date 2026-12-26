# Screen Specifications

These notes describe the current screens and their intended behavior. Features marked as future work are not part of the current navigation.

## Application shell

The main window uses a compact header with the Cassette wordmark, primary navigation, and connection status.

Current navigation:
- Now Playing
- Explore
- Search
- Library
- Settings

The interface should keep playback running while the user changes screens.

## First-run setup

The setup screen appears when no Client ID has been saved.

It explains that the user must create a Spotify developer app, enable the Web API, register the loopback redirect URI, and paste the Client ID. The Client Secret is not used.

Saving a valid Client ID takes the user into the application. Spotify authorization is started from Settings.

The setup screen also explains the Premium requirement for Web Playback SDK streaming.

## Now Playing

The cassette is the main element of this screen.

It shows:
- Current track title and artist on the printed label.
- Two reels and a visible tape path.
- Progress through the track.
- Supporting artwork and album information.
- Elapsed and total time.

The transport controls include play/pause, previous, next, shuffle, repeat, seek, and volume. Controls are disabled while Cassette is not ready to receive playback commands.

If Spotify is playing on another device, the screen identifies that device and offers a Play here instead action.

The reels rotate only while the playback provider reports that a track is playing.

## Explore

Explore contains the user's recently played music and top tracks when the relevant Spotify scopes and API responses are available.

Each item should use the metadata and artwork returned by Spotify. Empty and error states should explain when the service has no data to show.

## Search

Search supports tracks, artists, albums, and playlists.

The page provides:
- A search field.
- Result-type filters.
- Sorting options that apply to the selected result type.
- Pagination.
- Loading, no-results, and error states.

Search requests should be debounced. A previous request must not overwrite results from a newer query.

## Library

Library presents the user's available saved music collections, including playlists, saved albums, followed artists, and liked tracks.

Collection order and item identity should come from Spotify responses. The interface must not invent track counts, release dates, artwork, or descriptions.

## Detail pages

Album, artist, and playlist pages show the metadata and items returned by Spotify. Play and queue actions should be available only when the current provider supports them.

Do not display editing controls while playlist write access is unavailable.

## Settings

Settings contains:
- Spotify connection status.
- The saved Client ID.
- Connect, cancel, reconnect, and disconnect actions.
- A way to clear the Client ID and local session.
- Keyboard shortcut information.
- About and license information.

Disconnect removes the local Spotify session and unregisters the player. It does not cancel the user's Spotify subscription.

## Future work

The following items are not current screens or shipped functionality:
- A dedicated Mixtapes destination.
- A dark theme.
- System tray and window-state controls.
- Windows media transport integration.
- Additional playback-provider support.
