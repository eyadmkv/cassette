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
|---|---|---|
| npm install | Installs the JavaScript dependencies |
| npm run tauri dev | Runs Cassette with its native layer |
| npm run dev | Runs the frontend in a plain browser |
| npm run typecheck | TypeScript, no emit |
| npm run lint | ESLint |
| npm run test | Vitest |
| npm run check | Typecheck, lint and tests together |
| npm run rust:fmt | Rust formatting, checked |
| npm run rust:clippy | Clippy, with warnings as errors |
| npm run rust:test | The Rust tests |
| npm run check:rust | All three Rust checks, in that order |
| npm run check:all | Both halves: `check` then `check:rust` |
| npm run build | Builds the frontend |
| npm run tauri build | Builds the Windows installers |

The Rust scripts pass the flags below through `--manifest-path`, so they run from the
repository root and need no `cd`. The same three run from the native project by hand:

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

Pushing a `v*` tag builds the Windows installers on a Windows runner, records the source commit and tree in the manifest, signs the NSIS installer for the updater, and drafts the release. It does not wait for the Checks workflow. The installer-hook job tests the built artifact separately; the release draft depends on the installer build, not that proof job.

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

## Known dev-tooling audit findings

`npm audit` reports six findings, all of them in test and build tooling and none in what ships: vitest (critical, direct), vite (critical), tinypool (critical), @vitest/mocker (moderate), esbuild (moderate) and vite-node (moderate). `npm audit --omit=dev` reports zero, and nothing under `src/` imports any of them outside tests, so no shipped bundle contains them.

They were recorded on 28 December 2026 and left alone deliberately: the only fix npm offers is vitest 5.1.2, a major upgrade that would touch the whole test setup, and that is not something to land in the middle of a release. The upgrade path when someone picks it up: bump vitest to 5.x, take the vite and esbuild versions it pins, then run `npm run check` and `npm run build`. Do not treat a clean `npm audit --omit=dev` as a reason to forget it; a dev machine that runs the test suite still executes these packages.
