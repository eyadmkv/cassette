# Architecture

Cassette is a Tauri 2 application. React and TypeScript draw everything you see inside the Windows WebView; Rust does the few things a web page cannot do for itself.

## The layers

### React

React owns navigation, screens, form state and how playback looks.

- `App.tsx` creates the session, subscribes to auth and playback, and picks the screen.
- `Setup.tsx` is the first-run Client ID form.
- `Search.tsx` renders search results and their controls.
- `Browse.tsx` renders Explore, Library, and the album, artist and playlist pages.
- `Settings.tsx` handles connecting, disconnecting and resetting.
- `Cassette.tsx` draws the deck and its live label.

### Session and playback

`src/lib/session.ts` is the one place that knows how a session begins and ends. It holds the Client ID, the OAuth round trip, the token source, the API client, the catalog and the playback provider, so no screen has to reassemble that.

The playback contract and the shared state types live in `src/lib/playback.ts`. Screens subscribe to the provider's snapshot; they never call Spotify for playback state themselves.

### Spotify

Everything that talks to Spotify is under `src/lib/spotify`:

- `auth.ts` builds the PKCE request, exchanges the code, refreshes and expires tokens.
- `api.ts` is the HTTP client, with retry and error handling.
- `catalog.ts` reads search results and your library.
- `player.ts` owns the Web Playback SDK: loading it, starting it, tearing it down.
- `provider.ts` is the playback provider and sends commands to Cassette's own device.
- `types.ts` holds the normalised shapes the rest of the app uses, so Spotify's response format stops at this boundary.

### Native

`src/lib/native.ts` is the only file that calls Tauri commands. In Rust, `src-tauri/src` provides:

- Credential storage, protected with DPAPI on Windows. Other platforms fall back to a plain file, for development only.
- The loopback listener that catches the OAuth callback.
- Opening a URL in the default browser, restricted to what the app needs.
- The WebView2 encrypted-media probe that CI runs.

## How a session runs

1. You save a Spotify Client ID.
2. You press Connect, and the session starts the PKCE flow.
3. Rust opens the browser and listens on the loopback port.
4. The frontend checks the returned state and exchanges the code.
5. The session builds the API client and starts the Web Playback SDK.
6. The SDK reports ready and hands over Cassette's device ID.
7. Playback commands are sent to that device.
8. SDK events update the snapshot the interface renders.

## Who owns what

| State | Owner | Survives a restart |
|---|---|---|
| Route and form values | React | No |
| Client ID | Local app settings | Yes |
| Access token | Spotify auth module | No, it expires |
| Refresh token | Rust secure storage | Yes |
| Track and playback state | Playback provider | No |
| Reel animation | CSS and SVG | No |

## Where the lines are

- The frontend is a public client, so no Client Secret exists in it or anywhere near it.
- OAuth uses PKCE, and every attempt carries its own state value and its own redirect.
- The callback is checked before the code is exchanged.
- Long-lived credentials go straight to Rust.
- Tauri commands take narrow inputs and return narrow outputs.
- Opening an external URL is limited to the addresses the app actually needs.
- Tokens and authorization codes never reach a log.

## Testing

TypeScript checks, ESLint and Vitest cover the frontend; rustfmt, Clippy and cargo test cover the native side. The Windows workflow builds the real installer and asks WebView2 whether it can reach a supported key system. Sign-in and audio still need a person with a Premium account on Windows.

## Not built

No media transport controls, no tray icon, no start-at-login, no remembered window position, no updater. Each is its own piece of work.
