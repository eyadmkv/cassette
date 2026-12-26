# Development

## What you need

- Node.js 22 or later, with npm.
- A stable Rust toolchain.
- On Windows: the MSVC Rust target, the Microsoft C++ Build Tools and the Windows SDK.
- The Microsoft Edge WebView2 runtime.

The [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) page keeps the Windows list current.

## Commands

All of these run from the repository root.

| Command | What it does |
|---|---|
| npm install | Installs the JavaScript dependencies |
| npm run tauri dev | Runs Cassette with its native layer |
| npm run dev | Runs the frontend in a plain browser |
| npm run typecheck | TypeScript, no emit |
| npm run lint | ESLint |
| npm run test | Vitest |
| npm run check | Typecheck, lint and tests together |
| npm run build | Builds the frontend |
| npm run tauri build | Builds the Windows installers |

The Rust checks run from the native project:

```powershell
Set-Location src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test --all
```

## What the checks cover

The Linux job runs typecheck, lint, the unit tests and a production frontend build.

The Windows job runs Rust formatting, Clippy and the Rust tests, builds the x64 installer, then starts the packaged executable for the DRM check.

The DRM check asks WebView2 whether it can reach Widevine or PlayReady. It does not sign in to Spotify and it does not test audio output, so a pass means the shell can reach a key system and nothing more.

These still need a person on a Windows machine with a Premium account:

- Finishing the OAuth sign-in in the packaged app.
- Seeing Spotify register Cassette as a Connect device.
- Pressing play and hearing audio.
- Checking pause, seek, volume, shuffle, repeat and track changes against a real session.

## Working on the frontend in a browser

`npm run dev` serves the interface without Tauri. Nothing native works there: no credential store, no OAuth listener. Sign-in and playback have to be tested in the desktop build.

## Where the code lives

```text
src/
  App.tsx
  Setup.tsx
  Search.tsx
  Browse.tsx
  Settings.tsx
  TrackList.tsx
  Cassette.tsx
  lib/
    playback.ts
    session.ts
    native.ts
    format.ts
    sort.ts
    spotify/
      auth.ts
      api.ts
      catalog.ts
      player.ts
      provider.ts
      types.ts

src-tauri/
  src/
    lib.rs
    secure.rs
```

React owns rendering and interaction. Everything that talks to Spotify sits under `src/lib/spotify`. `src/lib/native.ts` is the only file that calls into Tauri, so the native surface can be read on one screen.

## Releases and provenance

The Checks workflow builds Windows installers on every push and uploads them with a manifest that records the source commit, the source tree, the run, the installer sizes and their SHA-256 hashes.

Record what was tested before merging:

```powershell
git rev-parse HEAD
git rev-parse HEAD^{tree}
```

Merge with a merge commit, never a squash or a rebase, so the tested tree survives the merge. Then compare both trees:

```powershell
git rev-parse main^{tree}
git rev-parse v0.1.0^{tree}
```

Both must equal the tree that produced the installer. A different tree means the artifact came from different source and must not be used. Check the tag as well as main, because a tag can point at a commit that main does not contain.

The release workflow still rebuilds the installers when a version tag is pushed. It does not promote the artifact from the tested branch run, so the tagged files are new binaries with new hashes. The draft release says so, and so should anyone describing the release: they are the same source, not the same bytes. Promoting the tested artifact is the change that would make an exact-artifact release possible, and it is not in the workflow yet.
