# Roadmap

This file is the canonical roadmap. Priorities are directional. Work should be split into small vertical slices and validated in the Windows desktop runtime.

## Phase 0 - Foundation and design prototype

- [x] Tauri 2 + React + TypeScript scaffold.
- [x] Initial Cassette Now Playing prototype.
- [x] Demo track switching and play/pause state.
- [x] Initial playback provider contract.
- [x] Product, architecture, design, and AI handoff documentation.
- [ ] Refine cassette geometry and responsive layout.
- [ ] Add real component boundaries and design tokens.
- [x] Add a local demo provider that implements the playback contract.
- [ ] Validate clean Windows install and packaged build.

## Phase 1 - Playback technical spike

- [ ] Verify Spotify Developer Terms and app registration model.
- [ ] Resolve the user-provided Client ID proposal with Spotify's current rules.
- [ ] Prove Web Playback SDK compatibility inside Tauri's WebView2 runtime.
- [ ] Prove Authorization Code with PKCE and callback handling.
- [ ] Confirm Premium gating and Connect device behavior.
- [ ] Confirm token storage and disconnect lifecycle.
- [ ] Record a go/no-go decision before production integration.

## Phase 2 - Functional Now Playing

- [ ] Real connection state.
- [ ] Current track, artist, album, and artwork.
- [ ] Confirmed playback state and reel synchronization.
- [ ] Previous, play/pause, and next.
- [ ] Progress and seeking where supported.
- [ ] Error handling and recovery.

## Phase 3 - Library and mixtapes

- [ ] Saved tracks.
- [ ] Albums.
- [ ] Artists.
- [ ] User playlists presented as mixtapes.
- [ ] Playlist detail and ordered tracks.
- [ ] Search.

## Phase 4 - Windows integration and polish

- [ ] Windows media transport controls.
- [ ] Media keys.
- [ ] Taskbar/tray behavior if useful.
- [ ] Settings and preferences.
- [ ] Light and dark themes.
- [ ] Installer assets and application icon.
- [ ] Release workflow and update strategy.

## Release gate

Do not ship public Spotify integration until the authorization model, access tier, Premium requirement, terms, and distribution permissions have been checked against current official Spotify documentation.
