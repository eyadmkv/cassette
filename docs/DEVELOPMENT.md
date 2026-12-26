# Development

## Requirements

- Node.js 22 and npm.
- Rust stable with the `x86_64-pc-windows-msvc` target for packaging.
- On Windows: the Microsoft C++ Build Tools, the Windows SDK and the WebView2
  Runtime. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run tauri dev` | Run the desktop app with the native layer |
| `npm run dev` | Run the interface in a browser, with no native layer |
| `npm run typecheck` | `tsc` over the whole project |
| `npm run lint` | ESLint, including the React hooks rules |
| `npm run test` | Vitest |
| `npm run check` | typecheck, lint and tests in one go |
| `npm run build` | Production bundle |
| `npm run tauri build` | Windows installers, on Windows only |

Rust:

```bash
cd src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## What can be checked where

Be precise about this, because the difference matters when reporting results.

**On any machine with Node:** typecheck, lint, unit tests and the production
bundle. These are the same commands CI runs on `ubuntu-latest`.

**On any machine with Rust:** `cargo fmt`, `cargo clippy`, `cargo test`. CI runs
these on `windows-latest`, because the native code uses Windows APIs.

**Only on Windows:** `npm run tauri build`, the packaged executable, the installer,
WebView2 behaviour, DPAPI credential storage, and anything to do with a real
Spotify session.

**Only with a Spotify Premium account:** that audio plays, that OAuth completes
against a real app, and that the Web Playback SDK registers as a device. No
automated check in this repository claims any of that.

## The DRM probe

The release workflow runs the packaged executable with `CASSETTE_EME_PROBE` set to
a file path. On startup the app asks the WebView2 runtime whether it can reach a
Widevine or PlayReady key system, writes the answer to that file and exits. The
result is attached to the workflow run and printed in the job summary.

It needs no Spotify account, and it answers the question that decides whether
playback can work at all in this shell. It does **not** prove that sound comes out.

To run it by hand on Windows:

```powershell
$env:CASSETTE_EME_PROBE = "$PWD\eme-probe.json"
.\src-tauri\target\release\cassette.exe
Get-Content .\eme-probe.json
```

## Browser-only development

`npm run dev` runs the interface without Tauri. The native calls become no-ops, so
there is no credential storage and no loopback listener, and connecting to Spotify
will not complete. It is useful for layout and for the parts of the interface that
do not need a session.

## Layout

```text
src/
  App.tsx              shell, navigation, Now Playing
  Setup.tsx            first run: Client ID and dashboard instructions
  Search.tsx           multi-type search, filters, sorting, paging
  Browse.tsx           Explore, Library, album, artist and playlist views
  Settings.tsx         connection, Client ID, disconnect, about
  TrackList.tsx        shared track list
  Cassette.tsx         the SVG deck
  lib/
    playback.ts        the provider contract and connection states
    session.ts         Client ID, OAuth, tokens, catalog, provider
    sort.ts            local sorting (pure, tested)
    format.ts          time and release-date formatting
    native.ts          the only module that calls into Rust
    spotify/
      auth.ts          PKCE, tokens, refresh
      api.ts           one HTTP client with retry and typed errors
      catalog.ts       typed reads of Spotify content
      player.ts        Web Playback SDK lifecycle
      provider.ts      playback state and device targeting
      types.ts         payload normalisers
src-tauri/
  src/lib.rs           commands: credentials, loopback callback, DRM probe
  src/secure.rs        DPAPI on Windows, plain file elsewhere
```

## Conventions

- TypeScript is strict, and `any` is an ESLint error. Remote payloads are
  `unknown` until a normaliser has read them.
- No new runtime dependency without a reason that would survive review. The
  native layer deliberately has none beyond Tauri: the Windows calls it needs are
  a few lines of FFI, which is cheaper than a dependency that cannot be audited
  here.
- Tauri capabilities stay at `core:default`. A new permission needs a reason.

## Release provenance

The tree that was tested, the tree that produced the installer, and the tree on
`main` after the merge must be the same tree. A merge commit has a new commit SHA
and that is expected; the tree SHA is what must match.

1. The tested head is a commit on the feature branch. Record it:

   ```bash
   git rev-parse <commit>
   git rev-parse <commit>^{tree}
   ```

2. The Windows job builds the installer from that commit and writes
   `manifest.json` next to it containing `source_commit`, `source_tree`, the run
   id, and each file's size and SHA-256. The same values go into the job summary.
3. Merge with a **merge commit**. A squash or a rebase produces a commit whose
   contents nobody ran.
4. After the merge, check the trees match:

   ```bash
   git rev-parse main^{tree}          # must equal the tested head's tree
   ```

   If they differ, the artifact is not the thing that was reviewed and it must not
   be shipped. Fix the divergence; do not ship it quietly.
5. Attach that artifact to the release. A release workflow rebuilds from the merged
   tree and therefore produces different bytes; when that happens the release notes
   carry both commits and both hashes instead of one being swapped for the other.
