# Roadmap

## Implemented

- Tauri 2 desktop shell with a React and TypeScript interface.
- Cassette Now Playing screen and SVG cassette.
- First-run setup for a user-supplied Spotify Client ID.
- Authorization Code with PKCE and a loopback callback.
- Access-token refresh and Windows DPAPI storage for the refresh token.
- Web Playback SDK player registered as Cassette's own Spotify Connect device.
- Playback controls, progress, volume, shuffle, and repeat.
- Search across tracks, artists, albums, and playlists.
- Result filters, local sorting, and pagination.
- Explore, Library, and album, artist, and playlist pages.
- Settings for connection, disconnect, and local reset.
- Frontend and Rust tests, CI checks, and Windows installer packaging.

Implementation does not mean every Spotify flow has been verified with a real account. See the next section.

## Before a public release

- [ ] Complete OAuth sign-in in the packaged Windows application.
- [ ] Test audio output with a Spotify Premium account on Windows.
- [ ] Test playback transfer, seek, volume, shuffle, repeat, and track changes with a real session.
- [ ] Test install, launch, upgrade, and uninstall on a clean Windows machine.
- [ ] Confirm the Spotify Personal-tier access limits and the intended distribution model.
- [ ] Resolve the Developer Policy questions about visual synchronization and replacing Spotify's core experience.
- [ ] Review the privacy information required for Spotify user data.
- [ ] Change the tag workflow to attach the exact installer artifact produced by the reviewed CI run.
- [ ] Decide whether to sign the Windows installer.

## Later improvements

- Windows media transport controls and media keys.
- System tray integration.
- Window position and size persistence.
- Dark theme.
- A dedicated Mixtapes destination.
- Additional playback providers, if there is a clear need and a supported integration route.

## Release rule

Do not publish a Spotify-connected release until the account requirements, API access tier, Developer Terms, Developer Policy, and any required written permissions have been reviewed.

The source tree used for the manual test and the installer must match the reviewed CI source tree. The current release workflow rebuilds installers on tags, so it does not yet satisfy the exact-artifact requirement.
