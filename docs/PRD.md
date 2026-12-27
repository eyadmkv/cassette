# Product requirements

## The product

A Windows desktop music player built around a cassette deck. Spotify supplies the catalogue and the playback; Cassette supplies the deck, the controls, search and the library.

Tauri 2, Rust, React, TypeScript, the Spotify Web API and the Web Playback SDK.

## The goal

A focused player with a design of its own, where the label and the reels follow the real playback session, and where finding music is still quick.

## Who it is for

Windows users who already pay for Spotify and would rather listen from a dedicated application than from a browser tab. Playback through the SDK needs Premium.

## What is built

- First-run setup for a Client ID you supply.
- Authorization Code with PKCE and a loopback callback.
- Refresh token in Windows DPAPI.
- A Web Playback SDK player that registers Cassette as its own Connect device.
- Play, pause, previous, next, seek, volume, shuffle, repeat.
- A cassette that draws the current track and its playback state.
- Search across tracks, artists, albums and playlists, with filters, sorting and paging.
- Explore and Library.
- Album detail groups tracks by confirmed Spotify disc numbers and supports side playback. It never invents a midpoint. The Library shelf stays at one standard-width spine per saved album and does not fetch every saved album's tracks.
- Settings for connecting, changing the Client ID, disconnecting and clearing the local session, plus shelf colour intensity, order, pull behavior and remembered position.
- Linux and Windows CI, including the Windows installer.

No one has yet played audio from the packaged app with a Premium account. A green build and a DRM probe are not that test.

## What it has to do

### Playback

- Show track, artist, album, artwork and progress when the provider has them.
- Send commands to Cassette's own device.
- Draw the controls and the reels from confirmed state, not from the click.
- Offer seek and volume only where the provider says they exist.
- Say when an action failed instead of leaving the interface in a state nobody confirmed.

### Spotify connection

- Public-client OAuth with PKCE.
- Check the callback state before exchanging the code.
- Access token in memory only.
- Refresh token in Windows DPAPI.
- A way to disconnect and clear the local session.
- No Spotify password, ever, and no Client Secret.

### Search and library

- Tracks, artists, albums, playlists.
- Real loading, empty and error states.
- Respect Spotify's result limit and page by offset.
- Sort what is loaded, never mutate the response.
- Only the scopes and endpoints Spotify actually grants.

### Interface

- The cassette is the centre of Now Playing.
- Track metadata is live text on the label.
- Reels turn only while playback is confirmed.
- Everything primary works from the keyboard.
- Reduced motion is respected.
- Usable at the supported window sizes.

## Out of scope

- Hosting or distributing audio.
- Downloading Spotify audio.
- Any backend or account service of mine.
- Feeds, comments, chat, public profiles.
- Playlist editing until Spotify's access for it is settled.
- Other platforms while this is Windows-first.
- Media keys, tray controls and automatic updates until they exist and have been tested.

## What Spotify allows

Spotify decides which accounts, apps, scopes and endpoints may use its platform. The Personal tier is for personal, non-commercial use, the owner needs Premium, and the app serves the owner plus up to five other users on its allowlist. The Web Playback SDK needs Premium. The updated Developer Policy applies to existing developers from 7 January 2027.

The restrictions on synchronising recordings with visual media, and on products that replace a core Spotify experience, have to be settled before public distribution. See [Spotify integration](SPOTIFY_INTEGRATION.md).

## What has to be true before this ships

- A clean Windows build.
- OAuth completes in the packaged app against a real Spotify app.
- A Premium session registers Cassette as a device and produces audio.
- The controls and state updates are checked against that session.
- Disconnect actually clears the local credentials.
- Tauri permissions stay limited to what the app uses.
- The README matches the build being released.
- The access tier and Developer Policy have been read again.
- The installer can be traced to the exact tree that was reviewed.
