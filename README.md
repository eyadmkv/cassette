# Cassette

A Windows desktop music player with an analog soul. Cassette brings the familiar details of a physical tape deck into a modern desktop listening experience.

> Early prototype. The interface currently uses local demo state. Spotify integration and streamed audio are not implemented yet.

## Direction

- A cassette deck sits at the centre of the listening experience.
- Mixtapes, albums, artists, and saved music live in a tactile library.
- Playback controls should feel physical while remaining accessible.
- The visual language uses warm paper, aged plastic, restrained orange accents, and printed tape-label typography.

## Stack

- [Tauri 2](https://v2.tauri.app/) for the Windows desktop shell.
- [React](https://react.dev/) and [TypeScript](https://www.typescriptlang.org/) for the interface.
- [Vite](https://vite.dev/) for frontend development and builds.
- Rust for native functionality when needed.

## Requirements

- Windows 10 or later with WebView2 Runtime.
- Node.js and npm.
- Rust toolchain.
- Microsoft C++ Build Tools and the Windows SDK.

See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) before building the desktop app.

## Run locally

```powershell
npm install
npm run tauri dev
```

Build the frontend:

```powershell
npm run build
```

Build Windows installers:

```powershell
npm run tauri build
```

## Current status

### In place

- Tauri 2 + React + TypeScript project foundation.
- Cassette-inspired Now Playing prototype.
- Local demo track switching and play/pause state.
- Animated reels while the demo player is playing.

### Planned

- Spotify account connection and playback.
- Real track metadata, artwork, playlists, albums, and saved tracks.
- Mixtape creation and editing.
- Windows media keys and system media transport controls.
- Persistent settings and secure token storage.
- Installer branding, app icon, and release automation.

## Spotify integration

Spotify integration has deliberately not been implemented in this initial scaffold. Cassette must follow Spotify's current developer terms, access requirements, and playback restrictions before an authentication or playback architecture is selected.

Do not ask users for their Spotify password or Client Secret. Do not commit access tokens, refresh tokens, or other credentials. OAuth should use an appropriate public-client flow, with token storage handled securely by the desktop application.

## Project structure

```text
src/
  App.tsx           Application shell and prototype state
  main.tsx          React entry point
  styles.css        Cassette-inspired visual system
src-tauri/
  capabilities/     Tauri window permissions
  src/              Rust desktop entry point
  tauri.conf.json   Desktop application configuration
docs/               Architecture and roadmap
```

## License

No license has been selected yet. Until one is added, normal copyright restrictions apply.
