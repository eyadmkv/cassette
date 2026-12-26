# Technical Decisions

## ADR-001: Tauri 2, Rust, React, TypeScript, and Vite

**Status:** Accepted for the Windows-first prototype  
**Decision date:** 2026-12-26

### Context

Cassette needs a native Windows desktop shell, a carefully designed and animated interface, a small distributable footprint, and access to Windows desktop APIs. The team also wants a technology stack that is practical to develop and maintain.

### Decision

Use:
- Tauri 2 for the desktop application framework.
- Rust for the native backend.
- React and TypeScript for the interface.
- Vite for frontend development and bundling.
- CSS and SVG for the cassette hardware, motion, and design system.

### Why this split

Tauri uses the operating system's WebView to render the frontend. The frontend is still a web application, while Rust provides native functionality through Tauri's message-passing bridge.

This is a deliberate split. Rust provides memory safety and strong performance for native operations, but rewriting the visual interface in Rust would not automatically make Cassette faster. The WebView still renders the interface, and Spotify network/SDK operations are mostly constrained by external services and browser runtime behavior.

### Performance expectations

- A small Tauri shell can reduce packaged application overhead compared with bundling a separate Chromium runtime.
- Rust is appropriate for native services, secure storage integration, OS APIs, and CPU-intensive work if such work appears.
- React/CSS can animate a small number of visual elements efficiently when rendering work is kept bounded.
- Spotify request latency, account/device state, and WebView SDK startup are likely to matter more to perceived playback responsiveness than the language used for the UI.
- Performance must be measured in the packaged Windows build, not inferred from language choice.

### Consequences

- The project has both a JavaScript and a Rust toolchain.
- UI work remains fast to iterate on with React and CSS.
- Native Windows features can be implemented in Rust.
- Cross-boundary types and command contracts must be kept explicit.
- UI animation must not depend on repeated Rust bridge calls.

### Alternatives considered

**Electron:** Rejected for now because it bundles Chromium and Node.js with the app. Tauri better fits the small native-shell direction.

**All-Rust UI:** Rejected because the product's visual work benefits from the web layout and styling ecosystem. It would add friction without a demonstrated performance requirement.

**Browser-only web app:** Rejected because the product needs desktop window, packaging, media-key, and Windows integration.

## ADR-002: Playback provider boundary

**Status:** Accepted

The UI depends on a Cassette-defined playback provider. This prevents Spotify-specific assumptions from spreading through components and allows demo playback and real playback to share UI behavior without pretending they are the same provider.

## ADR-003: No embedded Spotify Client Secret

**Status:** Accepted

Cassette is a distributed public desktop client. A secret embedded in a binary or frontend bundle is recoverable. Do not ship a Client Secret. Use an approved public-client authorization flow and verify current Spotify terms before implementing an integration.

## ADR-004: No premature backend or database

**Status:** Accepted

The first release does not need a Cassette-operated backend or a local relational database. Add persistent storage only for real user preferences or securely stored credentials, using fit-for-purpose mechanisms.

## ADR-005: The user supplies the Spotify Client ID

**Status:** Accepted (product owner decision, 2026-12-26)

Cassette is distributed as an open source application, and each user creates their
own Spotify app and pastes its Client ID into the first-run screen. No Client ID is
committed, bundled or shipped, and no Client Secret exists anywhere.

Consequences:
- The first-run experience is product surface, not setup documentation. It has to
  teach the dashboard steps, name the exact redirect URI, and refuse to present an
  unconfigured app as working.
- A Client ID is public. It is stored in local settings, which is why the rule
  against tokens in local storage does not apply to it.
- Changing the Client ID must start from a clean session: tokens issued to a
  different Spotify app are not reused.

## ADR-006: Loopback redirect with PKCE

**Status:** Accepted

The packaged app receives its OAuth redirect on `http://127.0.0.1:8899/callback`
through a listener in Rust, and falls back to a free port when 8899 is taken.

Spotify requires an exact redirect URI but accepts any port on a loopback address
in a PKCE request as long as the path matches, which is what makes the fallback
safe. A custom scheme was rejected: it needs OS-level registration and is less
predictable on Windows.

This replaces the previous hardcoded `http://127.0.0.1:1420/`, which only worked
while the Vite dev server was running.

## ADR-007: Credentials in DPAPI, not a bundled vault

**Status:** Accepted

The refresh token is sealed with `CryptProtectData` and stored in the app config
directory. No key is held by the app, the ciphertext is bound to the Windows
account, and there is no new dependency to audit: the call is a few lines of FFI.

Rejected: a bundled secrets crate or plugin, which adds weight and a dependency we
cannot verify here; and plain local storage, which is not credential storage.

Outside Windows the same file is written unencrypted and documented as
development-only. Pretending otherwise would be worse than saying it.

## ADR-008: The SDK device is the only playback target

**Status:** Accepted

Every playback command carries Cassette's own `device_id`. When Spotify reports no
active device, playback is transferred to Cassette (`play: false`) and the command
retried once. No command is ever sent to "the active device", because that is how
an app ends up controlling the phone in someone's pocket.

State comes from `player_state_changed`, with a local one-second tick for smooth
progress and a slow poll only to notice another device. Polling every three
seconds, as the previous version did, showed whichever device was active rather
than Cassette.

## ADR-009: Sorting happens locally

**Status:** Accepted

Spotify's search has no sort parameter and now caps `limit` at 10. Sorting is
therefore a pure function over the results already fetched, which keeps the source
array untouched, offers only the options the content type supports, and sorts a
missing value last rather than treating it as zero. Changing a sort or a filter
does not spend another request.
