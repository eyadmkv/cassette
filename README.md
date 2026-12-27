# Cassette

Cassette is a third party Spotify client.

It is a music player for Windows that looks like a cassette deck. Music plays through your own Spotify account, and the track is drawn onto a tape: the label carries the title and artist, the reels turn while it plays, and the transport buttons sit where your hand expects them. Records live on a shelf of tapes and planks rather than in a list, so finding something is a matter of pulling it out.

It is a Tauri 2 application. Rust does the native work, which here means the loopback listener that catches the sign-in reply, the Windows credential store, the Soloist engine and its download, and Discord. React and TypeScript draw the interface inside WebView2.

## You bring your own Spotify app

Cassette ships no Spotify credentials. There is no Client ID and no client secret inside it, so there is no shared secret to leak and no single application for Spotify to switch off.

You make a free Spotify app of your own and give Cassette its Client ID. The setup screen walks through it, and the redirect URI has to be exactly this:

```text
http://127.0.0.1:8899/callback
```

If something else holds port 8899, Cassette takes the next free port and sends Spotify there. Spotify accepts any port on a loopback address in a PKCE request as long as the path matches, so sign-in still works without registering a second URI.

You need Spotify Premium, because Spotify will not stream to a free account. New Spotify apps start on the Personal tier: personal, non-commercial use, for the owner and up to five people added in User Management. Anything beyond that is Spotify's Business tier, with their approval. [Access tiers](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) has the current rules.

## Playback: Soloist first, the SDK as the fallback

Cassette plays through **Soloist**, Spotify's own playback engine for Windows. It is a separate program from Spotify's distribution, and Spotify's licence does not allow anyone to redistribute it, so it is not inside our installer. The installer offers to fetch it from Spotify for you, and Settings can fetch it later.

Soloist needs an API key of its own, which comes from Spotify, entered in Settings. Without that key Cassette falls back to Spotify's **Web Playback SDK**, which registers Cassette as a device and streams inside WebView2. The SDK path is the fallback rather than the default: it plays, but the engine is the thing we build for, and the SDK keeps the app usable for someone who has not set a key up yet.

Spotify expires each Soloist build ninety days after it was built, and an expired build stops working rather than degrading. Cassette reads the installed build's date and warns you in Settings before it runs out.

## Lyrics

Lyrics come from seven sources, tried in order until one answers:

1. lrc.red
2. BiniLyrics
3. Better Lyrics
4. Better Lyrics Portato
5. LyricsPlus
6. Unison
7. LRCLIB

A match has to agree on title, artist and duration to within a few seconds, and prefers ISRC when a source files by it, so the panel would rather show nothing than the words to a different song. Several of these sources require attribution, so the panel names whichever one supplied the lyrics it is showing. That is a condition of using them, not a courtesy.

## Discord

Discord presence is off until you turn it on in Settings. When it is on, your Discord profile shows the track, artist, album and cover, with a progress bar, and the presence clears when playback stops. If Discord is not running, nothing happens and nothing is retried; the app never waits on it.

## Keyboard

Playback, unless a button, a field or a tape has focus:

- **Space** play or pause
- **Ctrl + Left** previous track
- **Ctrl + Right** next track

On the shelf:

- **Arrow keys** move between tapes and planks
- **Home** and **End** go to the first and last loaded tape
- **Page Up** and **Page Down** jump a screen
- **Enter** or **Space** pull a tape; press again to send it to the deck
- **Escape** puts it back
- **/** opens the alphabet strip, and typing a letter jumps to that letter; the arrow keys step through the strip while it is open

There is no keyboard shortcut for search yet; it is the button in the header.

## Building it

You need Node.js 22 or later and a stable Rust toolchain. On Windows you also need the Microsoft C++ Build Tools and the Windows SDK; the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) page has the current list.

```powershell
npm install
npm run tauri dev
```

The checks that run on every push:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

```powershell
Set-Location src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test --all
```

Windows installers, from a Windows machine:

```powershell
npm run tauri build
```

The Windows bundle and a WebView2 key-system probe run in CI on main and on releases; the fast checks run on every branch. The release path, what each run produces, and how a release is cut are in [Development](docs/DEVELOPMENT.md).

## Where it stands

Released versions are on the [releases page](https://github.com/eyadmkv/cassette/releases), and the app checks there for updates on launch.

Half-finished, in plain terms:

- Search pages by offset, so if Spotify reorders results between two requests an item can be skipped. Duplicates are dropped when pages merge; a skipped item cannot be recovered.
- The playlists, saved albums, followed artists and liked songs screens load the first fifty items and stop there.
- The installer's Soloist download is fixed in code and unproven in practice. 0.2.2 downloaded Soloist and then refused it because it could not read the build date; 0.2.3 reads that date, but no automated install has yet completed against Spotify's real archive, so nobody has watched it work end to end.
- Windows behaviour is covered by CI, but sign-in, audio and installing still need a person on a clean Windows machine.
- Credential storage outside Windows writes a plain file. That is for development only.

Being a third party client is the whole reason the Developer Policy matters here. Spotify's updated policy takes effect for existing developers on **7 January 2027**, and two of its restrictions bear on this design: synchronising recordings with visual media, and replacing Spotify's own interface. Whether Cassette sits inside the policy is unresolved, and that is a real constraint on anyone using or sharing a build rather than a footnote. Read [Spotify integration](docs/SPOTIFY_INTEGRATION.md) before handing a build to anyone else.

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

## Licence

MIT. See [LICENSE](LICENSE).

The Archivo typeface ships under the SIL Open Font License, and its licence travels with the installer. See [OFL.txt](src/assets/fonts/OFL.txt).

Cassette is an independent project. It is not affiliated with, endorsed by or sponsored by Spotify.
