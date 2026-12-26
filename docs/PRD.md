# Product Requirements

## Product

Cassette is a Windows desktop music player built around a cassette-deck interface. Spotify provides the catalogue and playback service. Cassette provides the desktop interface, player controls, search, and library browsing.

The current application uses Tauri 2, Rust, React, TypeScript, the Spotify Web API, and the Web Playback SDK.

## Goal

Give Windows listeners a focused music player with a distinct cassette design. Track information and animation should follow the actual Spotify playback session, while navigation and library tools remain practical.

## Audience

Windows users who already have Spotify accounts and prefer to listen from a desktop application. Streaming through the Web Playback SDK requires Spotify Premium.

## Current implementation

The application currently includes:

- First-run setup for a user-supplied Spotify Client ID.
- Authorization Code with PKCE and a loopback callback.
- Refresh-token storage through Windows DPAPI.
- A Web Playback SDK player that registers as Cassette's own Spotify Connect device.
- Playback controls for play, pause, previous, next, seek, volume, shuffle, and repeat.
- A cassette display that uses the current track metadata and playback state.
- Search for tracks, artists, albums, and playlists, with filters, sorting, and pagination.
- Explore and Library views.
- Album, artist, and playlist detail views.
- Settings for connection, Client ID, disconnect, and clearing local session data.
- Linux and Windows CI, including Windows installer packaging.

The packaged application has not yet completed a manual end-to-end playback test with a Spotify Premium account. A successful build or DRM capability probe does not establish that audio output works.

## Requirements

### Playback

- Display the current track, artist, album, artwork, and progress when the provider supplies them.
- Send playback commands to Cassette's own device.
- Reflect confirmed playback state in the controls and cassette animation.
- Support seek and volume only while the provider exposes those capabilities.
- Show an error when an action fails. Do not leave the interface in an unconfirmed state.

### Spotify connection

- Use a public-client OAuth flow with PKCE.
- Validate the callback state before exchanging an authorization code.
- Keep the access token in memory.
- Store the refresh token using Windows DPAPI on Windows.
- Provide a way to disconnect and remove the local session.
- Never request a Spotify password or use a Client Secret.

### Search and library

- Search tracks, artists, albums, and playlists.
- Provide clear loading, empty, and error states.
- Respect the Spotify search result limit and paginate with offsets.
- Keep local sorting separate from the source response.
- Browse available library collections and detail pages using only the scopes and endpoints permitted by Spotify.

### Interface

- Keep the cassette as the visual focus of Now Playing.
- Use track metadata as live text.
- Animate reels only while playback is active.
- Keep all primary controls keyboard accessible.
- Respect reduced-motion settings.
- Keep the app usable at the supported desktop window sizes.

## Out of scope

- Hosting or distributing audio.
- Downloading Spotify audio.
- A Cassette-operated account service or backend.
- Social feeds, comments, chat, or public profiles.
- Playlist editing until the required Spotify access and permissions are confirmed.
- Cross-platform release support during the Windows-first phase.
- Media-key integration, system tray controls, and automatic updates until they are implemented and tested.

## Platform constraints

Spotify controls which accounts, apps, scopes, and endpoints can use its platform. The Personal developer tier is for personal, non-commercial use and currently limits an app to five users. Streaming through the Web Playback SDK requires Premium. The updated Developer Policy is scheduled to apply to existing developers on January 7, 2027.

The restrictions concerning synchronization of recordings with visual media and products that replace Spotify's core experience need to be resolved before public distribution. See [Spotify Integration](SPOTIFY_INTEGRATION.md).

## Release criteria

Before calling a build ready for public distribution:

- A clean Windows build must complete.
- The packaged app must complete OAuth sign-in with a real Spotify app.
- A Spotify Premium session must register Cassette as a device and produce audio.
- Playback controls and state updates must be tested against a real session.
- Disconnect must clear local authentication data.
- Tauri permissions must remain limited to the operations the app uses.
- The README and setup instructions must match the released build.
- Spotify access-tier and Developer Policy requirements must be reviewed.
- The installer must be traceable to the exact source tree that was reviewed.
