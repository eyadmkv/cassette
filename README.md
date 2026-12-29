# Cassette

A desktop music player for Windows that plays your Spotify library and draws it as physical tapes. Albums sit on shelves with their real spines and artwork, the crate lets you flip through records one at a time, and whatever is playing comes out on a deck.

Cassette is written by one person, Eyad Mohammed. It is in **beta**. Some of it is unfinished and some of it breaks, and the rough parts are listed further down rather than left for you to find.

Current version: 0.12.0.

![The shelf](docs/images/library.png)

## Is it for you?

You need all four of these:

- **Windows 10 or 11, 64-bit.** That is the only thing it builds for.
- **Spotify Premium.** Cassette plays through Spotify's own playback SDK, and Spotify will not stream to a free account.
- **A Spotify developer app of your own**, for its Client ID. It is free and takes about ten minutes, once.
- **Patience with beta software.** Things break.

It is not for you if you are on macOS or Linux, if you want to play local files (off in this build), or if you want a Spotify client that behaves like Spotify.

## Is it safe to try?

- The source is here, under the MIT licence. The installer does not hide anything the repo does not have.
- Cassette ships no Spotify credentials. You bring your own Client ID, so there is no shared secret to leak and no single app for Spotify to switch off.
- Your Spotify sign-in token is kept in the Windows credential store, not in a plain file.
- It plays through Spotify's SDK. It does not download tracks, re-encode them or keep copies.
- One thing to read before you hand a build to someone else: Spotify's developer policy restricts clients that replace Spotify's own interface, and whether Cassette sits inside that line is unresolved. [Spotify integration](docs/SPOTIFY_INTEGRATION.md) has the detail.

## Install

1. Open the [releases page](https://github.com/eyadmkv/cassette/releases) and download the NSIS `setup.exe` or the `.msi`. They install the same app.
2. Run it. Windows 11 and recent Windows 10 already have the WebView2 runtime it draws in.
3. Connect Spotify, below. Nothing plays until you do.

### Connecting Spotify

Cassette has no Client ID of its own, so you make a Spotify app and give Cassette its Client ID. Once, in six steps.

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and sign in. Accept the terms if it asks.
2. Create an app. Any name and description will do.
3. Under Redirect URIs, add exactly this:

   ```text
   http://127.0.0.1:8899/callback
   ```

4. Tick Web API and save.
5. Copy the app's Client ID and paste it into Cassette.
6. Choose **Connect Spotify** and finish in your browser.

The Client ID is public configuration, not a secret. Cassette never asks for the client secret and never uses one.

If something else is already using port 8899, Cassette takes the next free port and sends Spotify there. Spotify accepts any port on a loopback address in a PKCE request as long as the path matches, so sign-in still works and you do not register a second URI.

New Spotify apps start on the Personal tier: personal, non-commercial use, the owner plus up to five people added in User Management. Beyond that is the Business tier, which needs a registered business and Spotify's approval. [Access tiers](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) has the current rules.

## What it does

![Now playing](docs/images/now-playing.png)

**The shelf.** Your albums drawn as tapes standing on shelves, each with its own spine and artwork. The whole library is there, laid out like a wall of tapes.

![The crate](docs/images/crate.png)

**The crate.** A crate you flip through record by record, the way you would go through a real one. It remembers where you stopped and opens there next time.

**Liked Songs in two panes.** The record on one side, the list on the other, so you can read the tracklist without losing the cover.

**A heart that saves.** One control saves the track that is playing.

**Lyrics**, with a source picker that lets you choose a source or leave it automatic. Words highlight as they are sung rather than the whole line at once.

**Transport on the taskbar.** Play, pause, previous and next on the Windows taskbar thumbnail, so you can skip without bringing the window forward.

**A square art window** that shows the whole cover instead of a crop.

**Search**, for tracks, artists, albums and playlists.

![Search](docs/images/search.png)

## Keyboard

Playback, unless a button, a field or a tape has focus:

- **Space** play or pause
- **Ctrl + Left** previous track
- **Ctrl + Right** next track

On the shelf:

- **Arrow keys** move between tapes
- **Home** and **End** go to the first and last tape
- **Page Up** and **Page Down** move a screen at a time
- **Enter** or **Space** pull a tape out
- **Escape** put it back
- **/** opens the alphabet strip; typing a letter jumps there, and the arrow keys step through the strip while it is open

There is no keyboard shortcut for search. It is the button in the header.

## Limits

What you are getting into, up front:

- **It is beta.** Things break. Some screens are half built.
- **Windows only.** There is no macOS or Linux build.
- **Spotify Premium is required.** A free account will not stream through the SDK.
- **Local playback is built and switched off while it is being finished.** Do not expect to point Cassette at a folder of files yet.
- **You need your own Spotify app**, and the Personal tier caps you at the owner plus five people.
- **Whether Cassette is inside Spotify's developer policy is unresolved.** See [Spotify integration](docs/SPOTIFY_INTEGRATION.md).

## How it is built

Cassette is a Tauri 2 application. Rust does the native work: the loopback listener that catches the sign-in reply, the Windows credential store, the taskbar transport row and opening links in your browser. React and TypeScript draw the interface inside WebView2. Playback comes from Spotify's Web Playback SDK, which registers Cassette as a device of its own, so the Spotify desktop app does not need to be running.

Sign-in is Authorization Code with PKCE, so there is no client secret anywhere in the app. The refresh token goes into the Windows credential store through DPAPI.

### Running it from source

You need Node.js 22 or later and a stable Rust toolchain. On Windows you also need the Microsoft C++ Build Tools and the Windows SDK; the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) page has the current list.

```powershell
npm install
npm run tauri dev
```

The checks:

```powershell
npm run check
npm run check:rust
```

`npm run check` runs the type check, lint and the frontend tests. `npm run check:rust` runs `cargo fmt --check`, `clippy -D warnings` and the Rust tests.

Run the type check as `npm run typecheck`, not as bare `tsc --noEmit`. The root `tsconfig.json` is a solution-style project with an empty `files` array and two references, so `tsc --noEmit` on its own checks nothing and exits 0 whatever the code says. `npm run typecheck` runs `tsc -b`, which builds the referenced projects. CI fails if the type check stops reading the source, so this cannot regress silently.

Installers, from a Windows machine:

```powershell
npm run tauri build
```

That writes an NSIS `.exe` and an `.msi`. CI, the release path and what each run produces are in [Development](docs/DEVELOPMENT.md).

### The rest of the documentation

[docs/INDEX.md](docs/INDEX.md) is the map: product brief, PRD, design system, screen specifications, architecture, technical decisions, and the quality checklist. It also says which document wins when two of them disagree.

## Licence

MIT. See [LICENSE](LICENSE).

The Archivo and Noto Sans Arabic typefaces ship under the SIL Open Font License, and both
licences travel with the installer. See [OFL.txt](src/assets/fonts/OFL.txt) and
[noto-sans-arabic-OFL.txt](src/assets/fonts/noto-sans-arabic-OFL.txt).

Cassette is an independent project. It is not affiliated with, endorsed by or sponsored by Spotify.
