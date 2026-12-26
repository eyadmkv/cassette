# Cassette

A Windows desktop music player with an analog soul.

Cassette is an open source Spotify client built around a cassette deck: the label
shows what is playing, the reels turn while the tape runs, and the keys are the
transport. It plays through Spotify's Web Playback SDK, so Cassette is its own
playback device and the official Spotify desktop app does not need to be open.

You bring your own Spotify Client ID. Cassette ships no credentials of any kind.

> **Honest status.** The application, the packaging and the automated checks are
> in place. Two things have not been verified by the person who wrote this code:
> that the packaged Windows build plays audio, and that the WebView2 runtime in
> that build can decrypt Spotify's audio at all. Both need a Spotify Premium
> account and a Windows machine. See [Known limitations](#known-limitations).

## Requirements

- Windows 10 or 11, 64-bit.
- A Spotify account with **Premium**. Spotify only streams through the Web
  Playback SDK for Premium accounts, and the account that owns your developer app
  also needs Premium.
- The Microsoft Edge WebView2 Runtime. Windows 11 includes it; the installer
  downloads it if it is missing.

## Install

Download the installer from the [releases page](https://github.com/eyadmkv/cassette/releases)
and run it. The build is unsigned, so Windows SmartScreen will ask you to confirm
before it runs.

## First run: your own Spotify Client ID

Cassette has no Spotify application of its own. You create one, which takes about
two minutes, and paste its Client ID into Cassette.

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard)
   and sign in. Accept the developer terms if this is your first time.
2. Choose **Create app**. Name it anything, for example `Cassette`. For the
   website, `https://github.com/eyadmkv/cassette` is fine.
3. Under **Redirect URIs**, paste exactly this, including the port and the path:

   ```
   http://127.0.0.1:8899/callback
   ```

4. Tick **Web API**, save, and open the app. Copy the **Client ID**.
5. Paste it into Cassette and press **Save**, then **Connect Spotify**. Your
   browser opens, you approve access, and the browser tells you to return to
   Cassette.

The Client ID is public information, not a secret. Leave the Client Secret alone:
Cassette never asks for it and has no use for it.

If the dashboard rejects the redirect URI, it is almost always a difference of one
character. `http://localhost:8899/callback` is not the same thing, and Spotify does
not accept `localhost` at all.

## Playback

Cassette registers itself as a Spotify Connect device. Playback commands are
always addressed to Cassette's own device; if another device is active, Cassette
takes playback over rather than quietly controlling your phone. When another
device is playing, the player says so and offers **Play here instead**.

Spotify requires Premium for this. On a Free account Cassette connects and then
refuses to play, which is Spotify's rule rather than a fault in the app.

## What it does

- Now Playing: the cassette label, the reels, transport keys, seek, volume,
  shuffle and repeat.
- Search: tracks, artists, albums and playlists, with filters and local sorting.
- Explore: your top tracks and recently played.
- Library: playlists, saved albums, followed artists and liked songs.
- Album, artist and playlist pages, with play and queue actions.
- Settings: change your Client ID, reconnect, disconnect, or forget everything.

Keyboard: **Space** plays or pauses. **Ctrl + Left/Right** is previous and next.

## Known limitations

- **Playback audio is unverified here.** No Spotify Premium account was available
  while this version was prepared, so nothing in this repository claims that audio
  plays. The release workflow does probe whether the packaged app can reach a
  Widevine or PlayReady key system, which is the precondition, and reports the
  answer; that is a capability check, not a listening test.
- **Windows behaviour is verified by the runner, not by hand.** The installer is
  built and the packaged executable is launched on a `windows-latest` runner. No
  one has clicked through the packaged app on a desktop.
- **Lists stop at 50 items** for playlists, saved albums, artists and liked songs,
  and search pages ten results at a time because that is Spotify's current limit.
- **Search does not deduplicate across pages.** Paging is by offset, so if
  Spotify's result order shifts between requests a row can appear twice. It is
  visible as a duplicate, never as a missing item.
- **Playback commands are not serialised.** Two clicks in the same tick can each
  decide a transfer to Cassette's device is needed. The second transfer is
  harmless (same device, `play: false`) but it is not prevented.
- **Only Windows is packaged.** The app builds and runs elsewhere for development,
  but the credential storage falls back to a plain file outside Windows.
- **Spotify's Developer Policy is unresolved.** Two clauses bear directly on this
  product; they are quoted in
  [docs/SPOTIFY_INTEGRATION.md](docs/SPOTIFY_INTEGRATION.md#8-policy-questions-that-are-not-resolved-here).
  Until Spotify answers them, treat a public release as a draft.
- Cassette is not affiliated with, endorsed by, or sponsored by Spotify.

## Development

```bash
npm install
npm run tauri dev      # the desktop app
npm run dev            # the interface in a browser, with no native layer
```

Checks, the same ones CI runs:

```bash
npm run typecheck      # tsc
npm run lint           # eslint
npm run test           # vitest
npm run build          # production bundle
npm run tauri build    # Windows installers, on Windows only
```

Rust checks run where a Rust toolchain exists:

```bash
cd src-tauri && cargo fmt --all -- --check && cargo clippy --all-targets -- -D warnings && cargo test
```

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for what can and cannot be verified
on a Linux machine.

## Documentation

- [Architecture](docs/architecture.md)
- [Technical decisions](docs/TECHNICAL_DECISIONS.md)
- [Spotify integration](docs/SPOTIFY_INTEGRATION.md)
- [Development](docs/DEVELOPMENT.md)
- [Quality checklist](docs/QUALITY_CHECKLIST.md)
- [Documentation index](docs/INDEX.md)

## Licence

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 Eyad Mohammed.

The bundled Archivo typeface is licensed under the SIL Open Font License; see
`src/assets/fonts/OFL.txt`.
