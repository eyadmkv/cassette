# Development

## Requirements

- Node.js 22 or later and npm.
- Rust stable.
- On Windows, the MSVC Rust target, Microsoft C++ Build Tools, and Windows SDK.
- Microsoft Edge WebView2 Runtime.

See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for the Windows toolchain.

## Commands

Run these from the repository root.

| Command | Description |
|---|---|
| npm install | Install JavaScript dependencies |
| npm run tauri dev | Run Cassette with its native desktop layer |
| npm run dev | Run the frontend in a browser |
| npm run typecheck | Run TypeScript checks |
| npm run lint | Run ESLint |
| npm run test | Run Vitest |
| npm run check | Run typecheck, lint, and tests |
| npm run build | Build the frontend |
| npm run tauri build | Build Windows installers |

Rust checks run from the native project directory:

~~~powershell
Set-Location src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test --all
~~~

## What the checks cover

The Linux CI job runs the TypeScript checks, lint, unit tests, and frontend production build.

The Windows CI job runs Rust formatting, Clippy, Rust tests, builds the Windows installer, and starts the packaged executable for the DRM capability check.

The DRM check asks WebView2 whether it can access Widevine or PlayReady. It does not sign in to Spotify and does not test audio output.

The following still require a manual test on a Windows machine with a Spotify Premium account:

- Complete OAuth sign-in in the packaged application.
- Confirm that Spotify registers Cassette as a Connect device.
- Start playback and confirm that audio can be heard.
- Check pause, seek, volume, shuffle, repeat, and track changes against a real session.

## Browser development

Run npm run dev to work on the frontend without Tauri. Native commands are unavailable in this mode, so credential storage and the OAuth callback listener do not work. Use the desktop build to test those features.

## Repository layout

~~~text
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
~~~

The React application owns rendering and interaction. Spotify authentication, API requests, and playback are grouped under src/lib/spotify. The native module in src/lib/native.ts is the frontend entry point for Tauri commands.

## Release and artifact provenance

The Checks workflow builds Windows installers on every push and uploads them with a manifest. The manifest records the source commit, source tree, workflow run, installer size, and SHA-256 checksum.

Before a merge, record the tested branch commit and tree:

~~~powershell
git rev-parse HEAD
git rev-parse HEAD^{tree}
~~~

Use a merge commit so the resulting main branch can preserve the tested tree. After merging, compare the tree:

~~~powershell
git rev-parse main^{tree}
~~~

The tree on main must match the tree that produced the installer. A different tree means the artifact was built from different source and must not be used.

**The current release workflow rebuilds installers when a version tag is pushed. It does not promote the installer artifact from the tested branch run.** The rebuilt files have new checksums and are not the same binaries the user reviewed. Do not describe them as the same artifact. The workflow must be changed to download and attach the tested artifact before an exact-artifact release process can be used.
