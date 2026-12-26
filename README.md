# Cassette

A Windows desktop music player built around a cassette deck.

Cassette connects to Spotify and presents the current listening session through a detailed cassette design. The label follows the track, the reels reflect playback state, and the transport controls stay close to the music.

The desktop app uses Tauri 2 and Rust for its native layer, with React and TypeScript in the Windows WebView. Spotify playback is provided by the Web Playback SDK.

## Features

- A cassette display with track title, artist, tape reels, and playback progress.
- Playback controls for play, pause, previous, next, seek, volume, shuffle, and repeat.
- Search for tracks, artists, albums, and playlists.
- Explore recently played music and top tracks.
- Browse playlists, saved albums, followed artists, and liked songs.
- Album, artist, and playlist detail pages.
- A separate Spotify Connect device for Cassette.
- OAuth sign-in using Authorization Code with PKCE.
- Refresh-token storage through Windows DPAPI.

## Requirements

- Windows 10 or 11, 64-bit.
- Microsoft Edge WebView2 Runtime.
- A Spotify Premium account for streaming through the Web Playback SDK.
- A Spotify developer app and its Client ID.

Cassette does not include a Client ID or Client Secret. Each user supplies a Client ID from their own Spotify developer app. Spotify's Personal tier is intended for personal, non-commercial projects and currently limits each app to five users. Review the current [Spotify access tiers](https://developer.spotify.com/documentation/web-api/concepts/access-token) before creating an app for use beyond personal testing.

## Set up Spotify

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and sign in.
2. Create an app and enable the Web API.
3. Add this redirect URI exactly as written:

   ~~~text
   http://127.0.0.1:8899/callback
   ~~~

4. Copy the app's Client ID.
5. Paste the Client ID into Cassette and save it.
6. Open Settings, choose **Connect Spotify**, and complete authorization in your browser.

Cassette uses the Client ID as public configuration. It never asks for or uses the Client Secret.

## Build from source

Install Node.js 22 or later and the Rust stable toolchain. Windows builds also require the Microsoft C++ Build Tools and Windows SDK. Follow the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/).

~~~powershell
npm install
npm run tauri dev
~~~

Run the frontend checks:

~~~powershell
npm run typecheck
npm run lint
npm run test
npm run build
~~~

Build the Windows installers from a Windows machine:

~~~powershell
npm run tauri build
~~~

Rust checks:

~~~powershell
Set-Location src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test --all
~~~

See [Development](docs/DEVELOPMENT.md) for CI and release details.

## Project status

The application, Spotify integration, and Windows packaging are implemented. Audio playback still needs an end-to-end test with a Spotify Premium account on a Windows machine. The automated DRM check reports whether the packaged WebView2 runtime can access a supported key system; it does not confirm that Spotify audio plays.

There is no public release yet. Windows test installers are uploaded as GitHub Actions artifacts for the corresponding workflow run.

Spotify's updated Developer Policy is scheduled to apply to existing developers on **January 7, 2027**. The restrictions on synchronizing recordings with visual media and replacing Spotify's core experience may affect this design. Read [Spotify integration](docs/SPOTIFY_INTEGRATION.md) before distributing a build.

## Known limitations

- Search pagination uses offsets and does not deduplicate across pages. If Spotify changes result order between requests, an item can appear more than once.
- Playback commands are not serialized. Closely spaced requests can each attempt to transfer playback to Cassette's device.
- Some library collections are limited to the first 50 items.
- Credential storage outside Windows uses a plain file and is intended for development only.
- Windows behavior has been checked in CI. A manual test on a clean Windows machine is still required for sign-in, audio playback, installation, and removal.
- Cassette's Spotify Developer Policy position is unresolved. See [Spotify integration](docs/SPOTIFY_INTEGRATION.md).

## Documentation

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

## License

Cassette is released under the MIT License. See [LICENSE](LICENSE).

The bundled Archivo typeface is distributed under the SIL Open Font License. See [OFL.txt](src/assets/fonts/OFL.txt).

Cassette is an independent project and is not affiliated with, endorsed by, or sponsored by Spotify.
