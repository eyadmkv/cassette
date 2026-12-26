# Cassette

Cassette is a music player for Windows that looks like a cassette deck. It plays through your own Spotify account and draws whatever is playing onto the tape: the label carries the title and artist, the reels turn while the music runs, and the transport buttons sit where your hand goes.

It is a Tauri 2 application. Rust does the native work, which here means the loopback listener that catches the sign-in reply, the Windows credential store and opening links in your browser. React and TypeScript draw the interface inside WebView2. Playback comes from Spotify's Web Playback SDK, which registers Cassette as a device of its own, so you do not need the Spotify desktop app running.

## What it does

- Shows the current track on a cassette: title, artist, tape reels, progress.
- Play, pause, previous, next, seek, volume, shuffle and repeat.
- Search for tracks, artists, albums and playlists.
- Recently played and your top tracks.
- Your playlists, saved albums, followed artists and liked songs.
- Album, artist and playlist pages.
- Its own Spotify Connect device.
- Sign-in with Authorization Code and PKCE, no client secret anywhere.
- Refresh token kept in the Windows credential store through DPAPI.

## What you need

- Windows 10 or 11, 64-bit.
- The Microsoft Edge WebView2 runtime, which ships with Windows 11 and recent Windows 10.
- Spotify Premium, because the Web Playback SDK will not stream to a free account.
- A Spotify developer app, for its Client ID.

## Your own Client ID

Cassette has no Client ID and no client secret inside it. You make your own Spotify app and paste its Client ID into Cassette on first run. Nothing is baked into the installer, so there is no shared secret to leak and no single app for Spotify to switch off.

New Spotify apps start on the Personal tier: personal, non-commercial use, the app owner plus up to five other users you add in User Management. The owner needs Premium. If you want to use Cassette beyond that, read [Access tiers](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) before you start, because the answer is the Business tier and that needs a registered business and Spotify's approval.

## Setting up Spotify

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and sign in.
2. Create an app.
3. Add this redirect URI, exactly:

   ```text
   http://127.0.0.1:8899/callback
   ```

4. Copy the app's Client ID.
5. Paste it into Cassette and save.
6. Open Settings, choose **Connect Spotify**, and finish in your browser.

The Client ID is public configuration, not a secret. Cassette never asks for the client secret and never uses one.

If something else is already using port 8899, Cassette takes the next free port and sends Spotify there. Spotify allows any port on a loopback address in a PKCE request as long as the path matches, so the sign-in still works and you do not have to register a second URI.

## Building it

You need Node.js 22 or later and a stable Rust toolchain. On Windows you also need the Microsoft C++ Build Tools and the Windows SDK; the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) page has the current list.

```powershell
npm install
npm run tauri dev
```

Frontend checks:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

Windows installers, from a Windows machine:

```powershell
npm run tauri build
```

Rust checks:

```powershell
Set-Location src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test --all
```

CI, the release path and what each run produces are in [Development](docs/DEVELOPMENT.md).

## Where it stands

The app, the Spotify integration and the Windows packaging are built. Nobody has yet sat in front of a Windows machine with a Premium account and heard audio come out of it, and I am not going to claim otherwise. The automated DRM check in CI only reports whether the packaged WebView2 runtime can reach a supported key system; it does not prove that Spotify streams.

There is no public release yet. Windows test installers are attached to the workflow run that built them, with a manifest of their file names, sizes and SHA-256 hashes.

Spotify's updated Developer Policy takes effect for existing developers on **7 January 2027**. Two of its restrictions matter to this design: synchronising recordings with visual media, and replacing Spotify's own interface. Read [Spotify integration](docs/SPOTIFY_INTEGRATION.md) before you hand a build to anyone else.

## What does not work yet

- Search pages by offset, so if Spotify reorders results between two requests an item can be skipped. Duplicates are dropped when pages merge, but a skipped item cannot be recovered.
- The playlists, saved albums, followed artists and liked songs screens load the first 50 items and stop there.
- Credential storage outside Windows writes a plain file. That is for development only.
- Windows behaviour is covered by CI. Sign-in, audio, installing and uninstalling still need a person on a clean Windows machine.
- Whether Cassette sits inside Spotify's Developer Policy is unresolved. See [Spotify integration](docs/SPOTIFY_INTEGRATION.md).

## The rest of the documentation

- [Product brief](docs/PRODUCT_BRIEF.md)
- [Product requirements](docs/PRD.md)
- [Design direction](docs/DESIGN_DIRECTION.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Screen specifications](docs/SCREEN_SPECIFICATIONS.md)
- [Interaction specification](docs/INTERACTION_SPEC.md)
- [User flows](docs/USER_FLOWS.md)
- [Architecture](docs/architecture.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Spotify integration](docs/SPOTIFY_INTEGRATION.md)
- [Development](docs/DEVELOPMENT.md)
- [Asset guide](docs/ASSET_GUIDE.md)
- [Quality checklist](docs/QUALITY_CHECKLIST.md)
- [Roadmap](docs/roadmap.md)

## Licence

MIT. See [LICENSE](LICENSE).

The Archivo typeface ships under the SIL Open Font License, and its licence travels with the installer. See [OFL.txt](src/assets/fonts/OFL.txt).

Cassette is an independent project. It is not affiliated with, endorsed by or sponsored by Spotify.
