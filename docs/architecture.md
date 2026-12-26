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

`src/lib/session.ts` owns the Spotify sign-in lifecycle, token source, API client, catalog and engine composition. It exposes the active playback engine through the shared interface, without exposing the concrete Spotify adapter to React.

`src/lib/playback.ts` defines `PlaybackEngine` and the normalized `PlaybackSnapshot`. The interface owns engine startup and shutdown, transport commands, seeking, volume and state subscription. Snapshots report the active device and playback position using engine-neutral fields. Screens depend on this contract only.

### Spotify

Everything that talks to Spotify is under `src/lib/spotify`:

- `auth.ts` builds the PKCE request, exchanges the code, refreshes and expires tokens.
- `api.ts` is the HTTP client, with retry and error handling.
- `catalog.ts` reads search results and your library.
- `player.ts` owns the low-level Web Playback SDK handle: loading it, starting it and tearing it down.
- `provider.ts` implements `PlaybackEngine` with the Web Playback SDK and Spotify Web API. It translates SDK and API state into the shared snapshot; the SDK device ID stays inside this adapter.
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
5. The session builds the catalog and the SDK-backed playback engine, then restores the Spotify session.
6. After authorization, the session starts the engine. The SDK adapter receives and retains its device ID internally.
7. Screens send transport and catalogue playback requests through `PlaybackEngine`.
8. The engine publishes normalized device, track and position state for the interface to render.

## Who owns what

| State | Owner | Survives a restart |
|---|---|---|
| Route and form values | React | No |
| Client ID | Local app settings | Yes |
| Access token | Spotify auth module | No, it expires |
| Refresh token | Rust secure storage | Yes |
| Track and playback state | Active playback engine snapshot | No |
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
