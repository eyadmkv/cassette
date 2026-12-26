# Development Guide

## 1. Prerequisites

For Windows development, install:
- A supported Node.js release and npm.
- Rust stable toolchain.
- Microsoft C++ Build Tools.
- Windows SDK.
- Microsoft Edge WebView2 Runtime.

Follow the current official Tauri Windows prerequisites:
https://v2.tauri.app/start/prerequisites/

## 2. Install

From the repository root in PowerShell:

```powershell
npm install
```

## 3. Run the desktop app

```powershell
npm run tauri dev
```

This runs Vite and opens the Tauri desktop shell.

For frontend-only work:

```powershell
npm run dev
```

Frontend-only mode does not prove native Tauri commands or Windows integrations work.

## 4. Checks

Frontend production build:

```powershell
npm run build
```

Rust formatting:

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml --check
```

Rust checks:

```powershell
cargo check --manifest-path src-tauri/Cargo.toml
```

Windows installer build:

```powershell
npm run tauri build
```

Run all checks that are relevant to the code changed. Do not claim checks passed unless the commands were actually run.

## 5. Environment configuration

- Never commit `.env` files containing credentials.
- If a local-only Spotify Client ID is needed for a test spike, document the required variable and keep it untracked.
- Never place a Client Secret in Vite environment variables. Vite variables prefixed for frontend exposure are bundled into client code.
- Do not add a real OAuth configuration until `docs/SPOTIFY_INTEGRATION.md` is updated with the approved model.

## 6. Coding conventions

- TypeScript strict mode stays enabled.
- Prefer small feature modules and typed domain models.
- Keep Spotify SDK and API details out of presentational components.
- Keep provider state transitions testable without the real Spotify service.
- Use CSS variables from `docs/DESIGN_SYSTEM.md`.
- Respect reduced motion and keyboard interaction.
- Keep Tauri capabilities minimal.
- Avoid unnecessary dependencies.

## 7. Current prototype boundaries

The existing Now Playing screen uses a fixed sample track list and local React state. It is suitable for visual experimentation only. There is no audio output, Spotify authentication, real track metadata, or secure token storage yet.
