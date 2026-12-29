# Technical decisions

The choices that shaped Cassette, and why I made them. Each one is still in use unless it says otherwise.

## ADR-001: Tauri 2, Rust, React and TypeScript

Tauri 2 for the desktop shell, Rust for the native work, React and TypeScript for the interface, Vite for development and bundling.

The frontend runs in the operating system's WebView and Rust reaches native services through Tauri commands. Tauri means no bundled Chromium, which is the main reason the installer is a couple of megabytes instead of a hundred. It does not follow that the app is light or fast because it is written in Rust; that has to be measured in the packaged Windows build, not assumed.

## ADR-002: Spotify sits behind a playback provider

The interface talks to a Cassette playback contract. Everything Spotify-specific lives under `src/lib/spotify`.

Two reasons: the screens do not need to know Spotify's request shapes, and playback state has one definition instead of one per component.

## ADR-003: No Client Secret, anywhere

Cassette is distributed as an executable. A secret inside an executable or its frontend bundle can be taken out of it, so there is no secret to take: the app uses a Client ID the user supplies.

## ADR-004: No backend, no database

Nothing in the product needs a server of mine. Preferences stay local and the Spotify session lives in the native credential store.

A backend or a database gets added when a real requirement asks for one, not in anticipation.

## ADR-005: The user brings their own Client ID

You create a Spotify app and paste its Client ID into Cassette. The ID is public configuration, not a credential, which is what makes this model work: no shared app to be switched off and nothing secret in the installer.

The catch is Spotify's access model. Personal-tier apps are for personal, non-commercial use, the owner needs Premium, and the app serves the owner plus up to five other people on their allowlist. That is fine for what this is and not fine for anything wider. Read the dashboard and the current terms before you hand the app to someone else.

Sources:
- https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers
- https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers

## ADR-006: Authorization Code with PKCE and a loopback callback

PKCE, with the browser doing the signing in and a local listener in Rust catching the reply.

```text
http://127.0.0.1:8899/callback
```

The listener checks the callback path, waits five minutes at most, and the frontend checks the state before the code is exchanged. The port falls back when 8899 is busy, and the same redirect travels through the exchange so Spotify sees what it sent.

The alternative was a custom scheme, which would have needed OS-level registration and a per-platform handler. Loopback keeps it in the app.

This OAuth flow remains the Web API authentication path for catalogue requests. It does not authenticate Spotify Soloist or replace Soloist's API key and Spotify Connect pairing.

## ADR-007: The refresh token goes to DPAPI

On Windows, Rust encrypts the refresh token with the Data Protection API and writes the result to the configuration directory. The access token never leaves memory.

Non-Windows builds write a plain file, because they exist for development and nothing else. That path is not a release target.

## ADR-008: Commands go to Cassette's own device

The original implementation used the Web Playback SDK to register Cassette as a Connect device, and every command carried that device ID.

When Spotify answered that no device was active, the app transferred playback to its own device and retried once. It did not quietly send the command to whatever else was playing, because that would start music somewhere the user was not looking.

State came from SDK events. A local timer moved the progress between them, and a slower poll noticed when playback had moved elsewhere.

**Status:** current. ADR-010 selected Soloist as a replacement for this path, and cdcc8c1 (28 Dec 2026) reversed that decision and left Soloist dormant, so what this ADR describes is what ships. The Soloist analysis in ADR-010 is kept as the record of a decision that was made and then withdrawn.

## ADR-009: Search results are sorted here

Spotify's search has no sorting. Cassette sorts what it has already received and never mutates the response it got.

Pages are ten items per type, advanced by offset, because that is the limit Spotify left us in February 2026. Sorting a page does not fetch another one, which is why a sort can only ever reorder what is loaded.

## ADR-010: Spotify Soloist is the playback engine (withdrawn)

**Status:** withdrawn. cdcc8c1 (28 Dec 2026, "Play through Spotify's own player, and leave Soloist dormant") put playback back on the Web Playback SDK and left Soloist dormant, and 5c49d4e removed the engine that only a hand-set flag could start. No build starts Soloist, and the installer neither offers it nor fetches it. The branch that would have removed the SDK, `feat/remove-sdk-engine`, is unmerged and older than the reversal. The analysis below is the record of the decision as it was made; it does not describe the app that ships.

**Decision:** use Spotify Soloist as Cassette's playback engine on the current Windows x64 target. Soloist runs as a separate headless Spotify Connect device and sends audio to the computer's normal audio output. Cassette owns the Soloist process and consumes its local WebSocket API through the native Rust layer.

### Why this path

The Web Playback SDK runs inside the WebView and makes the browser runtime responsible for the playback device. Soloist is an official headless Spotify client for Windows x64. It owns the Connect device and audio output, while its optional WebSocket API exposes playback state, events, controls, and queue data to a local integration.

This gives Cassette a process boundary around playback and removes WebView2's media playback stack from the audio path. It does not establish a performance or memory advantage; those must be measured in the packaged application.

### Credential boundaries

Cassette has two separate Spotify integration credentials:

- The Spotify Web API Client ID and PKCE session remain for catalogue access such as search, browse, and library requests. The Client ID is public configuration; no Client Secret is used.
- The Spotify Soloist API key belongs to the person who generated it. Each user must generate their own key. It is required to start Soloist and is separate from the Spotify Connect session that is created when the user selects Soloist in a Spotify app.

Soloist's setup command accepts the key through its prompt or standard input. The integration must send it through standard input, never as a process argument, and must not put it in logs, environment dumps, source files, the frontend bundle, or release artifacts. Soloist stores the provisioned key in its own data directory. Cassette separately stores the user-supplied key in its own app config directory, in a dedicated file encrypted with Windows DPAPI. This Cassette copy is separate from the Spotify refresh token. Non-Windows development builds follow the existing plaintext fallback and are not release targets. The key must never be returned to the frontend.

### Process and local API boundary

- Do not bundle, mirror, or redistribute the Soloist executable. The download source, user-facing download link, and installation workflow remain open decisions; this ADR does not prescribe or implement an installer.
- Resolve the executable in this order: (1) an explicit executable path saved in Cassette's settings, when configured; (2) `soloist.exe` under Cassette's app data directory at `soloist/soloist.exe`. If neither candidate exists, startup must fail with a diagnostic that names both candidate paths, including the fact that the settings path is not configured when applicable. No implicit PATH lookup or guessed install location is allowed.
- The current Settings screen does not yet expose the Soloist executable path. The Rust layer persists an optional override in Cassette's native settings and exposes it through the `soloist_executable_path_set` command. Until a screen calls that command, the override remains unset and startup checks the app-data fallback.
- The native Tauri commands `soloist_key_set` and `soloist_key_clear` save or remove the key. On Windows, the saved value is DPAPI-protected. If no key is configured, startup publishes the `Soloist key not configured` message on `soloist://state` as a connection error and leaves Cassette running.
- Startup always runs `soloist setup-api-key --data-dir <Soloist data directory>` before launching the daemon. Rust reads the DPAPI-protected Cassette copy and writes the key to the setup process through standard input. A provisioning failure prevents daemon launch and becomes a connection error state. The key is never passed in command arguments or environment variables.
- The native IPC boundary exposes `soloist_send` for validated WebSocket commands and emits the existing playback snapshot shape through `soloist://state`. Rust owns the child process and socket, restarts the daemon after unexpected socket/process termination, and terminates the child during Cassette shutdown. The frontend does not connect to Soloist's WebSocket directly.
- Keep the executable in a user-writable application-managed location. Keep Soloist's data and cache directories separate from Cassette's own settings and credential files.
- Start Soloist with a stable device name, explicit data and cache directories, and `--ws 127.0.0.1:0`. Port zero lets the operating system choose an available port.
- Read `ws.addr` and `ws.port` from Soloist's runtime data directory after startup. Validate the address as loopback before connecting. Treat missing, malformed, stale, or non-loopback endpoint files as startup failures.
- The Rust side owns the child process and WebSocket connection. React must communicate with that native layer through Tauri commands and events; it must not connect directly to the unauthenticated local WebSocket API.
- Monitor the child process and socket. Handle early exit, unexpected disconnect, restart, normal shutdown, and Soloist's expired-build exit code. Never leave an orphaned process after Cassette exits.
- Map Soloist events into the shared `PlaybackEngine` contract so screens remain independent of the engine.

Spotify documents that the WebSocket API has no built-in client authentication, authorization, TLS, Origin validation, CSRF protection, or browser-facing security controls. Loopback binding is mandatory, but loopback alone does not make the service authenticated. Keeping the socket behind Rust IPC limits browser exposure and gives Cassette one place to validate commands and process state.

### Protocol mapping

Soloist sends JSON text frames. A connected client receives `auth_state` and, when a Connect session already exists, `playback_state`. It also exposes playback update, position-sync, queue-change, result, and error events.

The documented commands cover state and queue reads, play, pause, next, previous, seek, volume, shuffle, repeat, queue insertion, activate, and deactivate. Repeat mode must be mapped deliberately: Soloist represents context repeat and track repeat with two separate commands, so the native adapter must serialize those changes and send them in the documented order.

Cassette must reconcile its UI from Soloist events and query snapshots. A command acknowledgement is not proof that the requested audible state has been reached.

### Build lifetime and updates

Spotify says each Soloist build expires 90 days after its build date. An expired daemon exits with code `10`. Cassette must show a recoverable update state and direct the user to Spotify's official download page. It must not redistribute a replacement binary or silently use an expired build.

The app must record the installed Soloist version and build timestamp, detect expiry before or during startup where possible, and explain when a newer official build is required. The Soloist executable's update lifecycle is separate from Cassette's Tauri updater.

### Scope and verification still required

This decision does not mean the Soloist integration has already been implemented, that the existing Web Playback SDK provider has been removed, or that Spotify has approved Cassette's product or distribution model.

The 0.1 spike is complete only after the project demonstrates all of the following:

1. Start, stop, monitor, and recover the Soloist process on Windows.
2. Provision a user-generated API key without exposing it in arguments, logs, or frontend state.
3. Discover and connect to the WebSocket endpoint while enforcing loopback-only access.
4. Read authentication, playback, metadata, position, and queue state.
5. Exercise the documented transport, seek, volume, shuffle, repeat, and queue commands.
6. Handle disconnects, process crashes, and the 90-day expiry path.
7. Verify that Soloist is installed and updated from Spotify's official distribution source without being bundled by Cassette.
8. Complete a packaged Windows listening session with a Premium account.

References:
- https://developer.spotify.com/personal/documentation/soloist
- https://developer.spotify.com/personal/documentation/soloist/concepts/overview
- https://developer.spotify.com/personal/documentation/soloist/concepts/authentication
- https://developer.spotify.com/personal/documentation/soloist/features
- https://developer.spotify.com/personal/documentation/soloist/howtos/basic-integration
- https://developer.spotify.com/personal/documentation/soloist/reference/websocket-api
- https://developer.spotify.com/personal/documentation/soloist/reference/command-line
- https://developer.spotify.com/personal/documentation/soloist/reference/downloads-and-updates
