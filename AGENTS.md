# Agent Instructions

Cassette is a Windows-first desktop music player with a carefully crafted analog cassette-deck identity.

Before implementation, read:
- `CLAUDE.md` for repository-wide coding and agent rules.
- `docs/INDEX.md` for the documentation map.
- `docs/PRD.md` for scope and acceptance criteria.
- `docs/DESIGN_DIRECTION.md` and `docs/DESIGN_SYSTEM.md` for visual work.
- `docs/architecture.md` for technical boundaries.
- `docs/SPOTIFY_INTEGRATION.md` before any Spotify-related change.

Keep Tauri 2 + Rust as the native desktop layer and React + TypeScript as the WebView UI. Do not rewrite the interface in Rust. Do not add Electron.

Never collect Spotify passwords or ship a Client Secret. The per-user Client ID
model is decided: every user supplies their own Client ID, and none is committed,
bundled or shipped. Do not fake live Spotify behavior, and do not claim playback
was tested without a Spotify Premium account on Windows.

Follow the design tokens, preserve accessibility and reduced-motion behavior, keep Tauri permissions minimal, and update documentation when decisions or shipped behavior change.
