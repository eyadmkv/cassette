# Architecture

Cassette is a Tauri 2 desktop application. React and TypeScript render the interface in the Windows WebView. Rust handles the native operations that the frontend cannot perform directly.

## Application layers

### React application

The React application owns navigation, screen rendering, form state, and playback presentation.

- App.tsx creates the session, subscribes to authentication and playback state, and selects the active screen.
- Setup.tsx handles the first-run Client ID form.
- Search.tsx renders Spotify search results and result controls.
- Browse.tsx renders Explore, Library, and album, artist, and playlist pages.
- Settings.tsx handles connection, disconnection, and local reset.
- Cassette.tsx renders the SVG cassette and its live label.

### Session and playback

The session in src/lib/session.ts coordinates the Client ID, authentication, catalog client, and playback provider.

The playback contract and shared state types live in src/lib/playback.ts. UI components subscribe to provider state rather than making Spotify requests directly.

### Spotify integration

The Spotify modules are grouped under src/lib/spotify:

- auth.ts builds the PKCE authorization request, handles token exchange, refresh, and expiry.
- api.ts provides the HTTP client, retry behavior, and API error handling.
- catalog.ts reads search results and user library content.
- player.ts owns Web Playback SDK initialization and lifecycle.
- provider.ts implements the playback provider and routes commands to Cassette's device.
- types.ts defines the normalised data used by the rest of the application.

### Native layer

src/lib/native.ts is the frontend entry point for Tauri commands.

The Rust code under src-tauri/src provides:
- Secure credential storage.
- The loopback OAuth callback listener.
- A restricted external URL opener.
- The WebView2 encrypted-media capability probe used by CI.

On Windows, the refresh token is protected with DPAPI. Non-Windows builds use a plain file fallback for development.

## Runtime flow

1. The user saves a Spotify Client ID.
2. The session starts the PKCE authorization flow when the user connects.
3. Rust opens the browser and listens for the loopback callback.
4. The frontend validates the returned state and completes the token exchange.
5. The session creates the Spotify API client and initializes the Web Playback SDK.
6. The SDK reports when Cassette is ready and supplies its device ID.
7. Playback commands target that device ID.
8. SDK events update the provider snapshot, which the UI renders.

## State ownership

| State | Owner | Persistence |
|---|---|---|
| Current route and screen-local form values | React | No |
| Client ID | Local app settings | Local |
| Access token | Spotify auth module | Memory |
| Refresh token | Rust secure storage | DPAPI on Windows |
| Current track and playback state | Playback provider | No |
| Cassette reel animation | CSS/SVG | No |

## Security boundaries

- The frontend is a public client. It must not contain a Spotify Client Secret.
- OAuth uses PKCE and a per-attempt state value.
- Callback input is checked before the authorization code is exchanged.
- Long-lived credentials are passed to the Rust secure-storage layer.
- Tauri commands have narrow inputs and outputs.
- External URL opening is restricted to the URLs required by the application.
- Spotify tokens and authorization codes must not appear in logs.

## Testing

Frontend behavior is covered by TypeScript checks, ESLint, and Vitest. Rust code is checked with rustfmt, Clippy, and cargo test.

The Windows workflow builds the packaged app and checks whether WebView2 exposes a supported encrypted-media key system. Real Spotify sign-in and audio playback still require a manual test with a Premium account on Windows.

## Not implemented

The current native layer does not provide Windows media transport controls, a system tray, automatic startup, window-state persistence, or an update service. These remain separate work items.
