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

The catch is Spotify's access model. Personal-tier apps are for personal, non-commercial use, the owner needs Premium, and the app serves the owner plus up to five other people on its allowlist. That is fine for what this is and not fine for anything wider. Read the dashboard and the current terms before you hand the app to someone else.

Sources:
- https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers
- https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers

## ADR-006: Authorization Code with PKCE and a loopback callback

PKCE, with the browser doing the sign-in and a local listener in Rust catching the reply.

```text
http://127.0.0.1:8899/callback
```

The listener checks the callback path, waits five minutes at most, and the frontend checks the state before the code is exchanged. The port falls back when 8899 is busy, and the same redirect travels through the exchange so Spotify sees what it sent.

The alternative was a custom scheme, which would have needed OS-level registration and a per-platform handler. Loopback keeps it in the app.

## ADR-007: The refresh token goes to DPAPI

On Windows, Rust encrypts the refresh token with the Data Protection API and writes the result to the configuration directory. The access token never leaves memory.

Non-Windows builds write a plain file, because they exist for development and nothing else. That path is not a release target.

## ADR-008: Commands go to Cassette's own device

The Web Playback SDK registers Cassette as a Connect device, and every command carries that device ID.

When Spotify answers that no device is active, the app transfers playback to its own device and retries once. It does not quietly send the command to whatever else is playing, because that would start music somewhere the user is not looking.

State comes from SDK events. A local timer moves the progress between them, and a slower poll notices when playback has moved elsewhere.

## ADR-009: Search results are sorted here

Spotify's search has no sorting. Cassette sorts what it has already received and never mutates the response it got.

Pages are ten items per type, advanced by offset, because that is the limit Spotify left us in February 2026. Sorting a page does not fetch another one, which is why a sort can only ever reorder what is loaded.
