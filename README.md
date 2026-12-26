# Cassette

A Windows desktop music player with an analog soul.

Cassette turns the feeling of putting on a favorite mixtape into a modern desktop listening experience. A carefully crafted cassette deck sits at the center of the player, with its label reflecting the current track and its reels responding to actual playback.

> **Project status:** Early prototype. The current Now Playing screen uses local demo state. It does not stream audio or connect to Spotify yet.

## Product direction

- An original, tactile cassette-deck interface.
- A calm music library for playlists, albums, artists, and saved tracks.
- Mixtape-style presentation for personal playlists.
- Playback controls that feel physical and remain accessible.
- A warm analog visual language with modern desktop behavior.

## Technology

| Layer | Technology | Responsibility |
|---|---|---|
| Desktop shell | Tauri 2 | Window, packaging, native integration |
| Native backend | Rust | OS services, secure storage, Windows features |
| UI | React + TypeScript | Layout, interaction, application state |
| Styling | CSS + SVG | Cassette artwork, design system, animation |
| Tooling | Vite | Frontend development and builds |

Rust powers the native layer. The interface is rendered by the operating system's WebView. This split keeps the app lightweight while preserving the flexibility needed to build a detailed, animated cassette interface.

## Getting started

### Requirements

- Windows 10/11.
- Node.js and npm.
- Rust stable toolchain.
- Microsoft C++ Build Tools and Windows SDK.
- Microsoft Edge WebView2 Runtime.

See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/).

### Run the desktop app

```powershell
npm install
npm run tauri dev
```

For frontend-only development:

```powershell
npm run dev
```

Build the frontend:

```powershell
npm run build
```

Build Windows installers:

```powershell
npm run tauri build
```

## Project documentation

Start with [Claude Code instructions](CLAUDE.md) when using an AI coding agent.

The documentation index is in [docs/INDEX.md](docs/INDEX.md). The most important documents are:

- [Product brief](docs/PRODUCT_BRIEF.md)
- [Product requirements (PRD)](docs/PRD.md)
- [Architecture](docs/architecture.md)
- [Design direction](docs/DESIGN_DIRECTION.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Screen specifications](docs/SCREEN_SPECIFICATIONS.md)
- [Interaction specification](docs/INTERACTION_SPEC.md)
- [Spotify integration constraints](docs/SPOTIFY_INTEGRATION.md)
- [Roadmap](docs/roadmap.md)

## Spotify integration

Spotify is the intended initial music provider. Real authentication and playback are not implemented yet.

The Spotify Web Playback SDK requires Spotify Premium. The exact authorization, app-registration, user-provided Client ID, and distribution model must be checked against Spotify's current terms before production integration. Cassette must never embed a Client Secret or ask users for their Spotify password.

See [Spotify integration](docs/SPOTIFY_INTEGRATION.md) for the current decision and official references.

## License

Cassette is licensed under the [MIT License](LICENSE).

Copyright (c) 2026 Eyad Mohammed.
