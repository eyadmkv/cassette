# Architecture

This is the canonical architecture document. Read it together with `docs/TECHNICAL_DECISIONS.md` and `docs/SPOTIFY_INTEGRATION.md`.

## 1. Overview

Cassette is a Tauri 2 desktop application with a React/TypeScript interface rendered in the operating system's WebView and a Rust native backend.

The application is split by responsibility:

- **React + TypeScript:** interface, layouts, visual state, user interaction, and browser-compatible SDK integration.
- **Rust + Tauri:** native desktop lifecycle, operating-system integration, secure local services, and narrowly scoped commands.
- **Playback provider:** a stable interface between the UI and whichever Spotify playback integration is permitted and technically validated.
- **Spotify platform:** remote authorization, catalog metadata, and playback capabilities. It is an external dependency.

Rust does not render the interface. Tauri uses a system WebView to render HTML/CSS/JavaScript and provides message passing between that frontend and native Rust commands.

## 2. High-level component model

```text
┌──────────────────────────────────────────────────────────┐
│                     Cassette Desktop                      │
│                                                          │
│  ┌──────────────────────── React / TypeScript ─────────┐ │
│  │ App Shell                                           │ │
│  │  ├── Navigation                                     │ │
│  │  ├── Now Playing                                    │ │
│  │  ├── Library / Playlists / Albums / Artists         │ │
│  │  ├── Settings                                       │ │
│  │  └── Shared UI components                           │ │
│  │                                                     │ │
│  │ Application state                                   │ │
│  │  ├── Playback state                                 │ │
│  │  ├── Library state                                  │ │
│  │  └── Preferences                                    │ │
│  │                                                     │ │
│  │ PlaybackProvider interface                          │ │
│  └─────────────────────────┬───────────────────────────┘ │
│                            │                              │
│       Spotify SDK / Web API as permitted                  │
│                            │                              │
│  ┌─────────────────────────▼───────────────────────────┐ │
│  │                  Tauri / Rust                        │ │
│  │  ├── Secure token storage adapter                   │ │
│  │  ├── OAuth callback / deep-link handling            │ │
│  │  ├── Windows media integration                      │ │
│  │  ├── System tray and window services                │ │
│  │  └── Typed, narrow Tauri commands                    │ │
│  └─────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
                            │
                            ▼
                    Spotify Platform
```

The SDK may run in the WebView if the technical spike proves compatibility. Rust should not proxy or reimplement the SDK without a concrete reason.

## 3. Frontend organisation

The tree as it exists today, not as it was hoped to look:

```text
src/
  App.tsx              shell, navigation, Now Playing
  Setup.tsx            first run: Client ID and dashboard instructions
  Search.tsx           multi-type search, filters, sorting, paging
  Browse.tsx           Explore, Library, album, artist, playlist views
  Settings.tsx         connection, Client ID, disconnect, about
  TrackList.tsx        shared track list
  Cassette.tsx         the SVG deck
  lib/
    playback.ts        provider contract and connection states
    session.ts         Client ID, OAuth, tokens, catalog, provider
    sort.ts, format.ts pure helpers
    native.ts          the only module that calls into Rust
    spotify/           auth, api, catalog, player, provider, types
src-tauri/
  src/lib.rs           commands: credentials, loopback callback, DRM probe
  src/secure.rs        DPAPI on Windows, plain file elsewhere
```

Folders are introduced when there is code for them. There is no `features/` tree
and no state library, because neither is needed yet.

## 4. Domain boundaries

### UI layer

The UI consumes typed state and calls application actions. Components must not directly construct Spotify HTTP requests, store OAuth tokens, or contain authorization logic.

### Playback provider

The provider abstracts:
- Connection state.
- Current-track snapshot.
- State subscription.
- Supported playback controls.
- Progress, seek, and volume capabilities.

The current `src/lib/playback-provider.ts` is an initial contract. Review and extend it before implementing a real provider. Capabilities should be explicit. Do not assume every command is supported on every account, device, or access tier.

### Spotify adapter

The Spotify adapter owns authorization, token renewal, SDK initialization, Web API requests, pagination, remote-payload mapping, and provider error normalization.

### Rust native layer

Rust should expose narrow, typed commands for operations that require native access:
- Read/write/delete a token through OS secure storage.
- Receive an OAuth callback using an approved redirect approach.
- Integrate with Windows media transport controls.
- Manage tray, window, and startup behavior if implemented.

Do not create a generic command that executes arbitrary shell commands or accepts arbitrary filesystem paths from the frontend.

## 5. State ownership

| State | Owner | Persistence |
|---|---|---|
| Active route and open dialogs | React | No |
| Current track and playback snapshot | Playback provider | No |
| OAuth tokens | Native secure-storage service | OS-protected |
| User preferences and theme | Preferences service | Local |
| Library response cache | Provider/service, only if permitted | Avoid persistent caching until terms are reviewed |
| Cassette animation phase | CSS/visual component | No |

The UI renders from provider snapshots and provider events. Optimistic controls may show pending feedback, but must reconcile with actual provider state.

## 6. Native communication

- Use typed Tauri commands with narrow payloads.
- Validate inputs again in Rust.
- Keep command responses serializable and stable.
- Do not expose raw token values to React if the native layer can perform the operation itself.
- Avoid high-frequency bridge calls.
- Keep permissions explicit in Tauri capabilities.

## 7. Security model

- Treat the React WebView as a public client.
- A distributed desktop binary cannot protect an embedded Client Secret.
- Prefer an OAuth flow designed for public clients, such as Authorization Code with PKCE, when supported and required.
- Store long-lived credentials through OS-backed secure storage after threat-model review.
- Restrict Tauri capabilities and remote origins.
- Validate callback state and PKCE verifier lifecycle.
- Never trust callback data without validating the expected state and format.

## 8. Failure boundaries

Spotify failures should not take down the window or local navigation. Distinguish:
- Not connected.
- Waiting for authorization.
- Connected but no active playback device.
- Premium requirement not met.
- Permission/scope missing.
- Network unavailable.
- Rate limited.
- Token expired or revoked.
- Playback command unsupported.
- Provider initialization failed.

Each state should have a useful recovery action.

## 9. Testing strategy

- Unit-test domain mapping and provider state transitions.
- Test the demo provider without Spotify credentials.
- Test Spotify adapter behavior with mocked HTTP/SDK boundaries.
- Test Rust token-storage commands separately.
- Test Tauri commands and callback handling.
- Manually test Web Playback SDK compatibility inside the actual Windows WebView2 runtime.
- Build and smoke-test the packaged Windows application.

## 10. Constraints

Do not add a backend server, local relational database, multi-provider plugin framework, or global state library until requirements justify it. Start small and preserve clear boundaries.
