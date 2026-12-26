# Technical Decisions

## ADR-001: Tauri, Rust, React, and TypeScript

**Status:** In use

Cassette uses Tauri 2 for the desktop shell, Rust for native operations, and React with TypeScript for the interface. Vite handles frontend development and bundling.

The frontend runs in the operating system's WebView. Rust provides access to native services through Tauri commands.

Tauri avoids bundling a separate Chromium runtime, but the choice of Rust does not by itself guarantee lower memory use or faster playback. Measure resource use in the packaged Windows application.

## ADR-002: Keep Spotify behind a playback provider

**Status:** In use

The interface depends on a Cassette playback contract. Spotify-specific authorization and playback code stays under src/lib/spotify.

This keeps the UI separate from Spotify request details and gives playback state one defined shape.

## ADR-003: Do not ship a Spotify Client Secret

**Status:** In use

Cassette is a distributed desktop application. A secret embedded in its executable or frontend bundle could be extracted.

The application uses a Client ID supplied by the user and does not request or store a Client Secret.

## ADR-004: No Cassette backend or database

**Status:** In use

The current product does not require a Cassette-operated server or relational database. User preferences are kept locally, and the Spotify session uses the native credential-storage layer.

Add a backend or database only when a concrete product requirement needs one.

## ADR-005: User-supplied Spotify Client ID

**Status:** In use

Each user creates a Spotify developer app and enters its Client ID in Cassette. The ID is public configuration; it is not a credential.

Spotify introduced the Personal tier for hobby projects, learning, and personal, non-commercial use. Spotify states that Personal-tier apps can serve up to five users. Check the dashboard and current terms before using this model for wider distribution.

References:
- https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers
- https://developer.spotify.com/documentation/web-api/concepts/access-token

## ADR-006: Authorization Code with PKCE and a loopback callback

**Status:** In use

Cassette uses Authorization Code with PKCE. The browser completes sign-in, then returns to a local callback listener in the Rust layer.

The registered redirect URI is:

~~~text
http://127.0.0.1:8899/callback
~~~

The listener validates the callback path and waits for a limited time. The frontend validates the OAuth state before exchanging the code.

## ADR-007: Store the refresh token with Windows DPAPI

**Status:** In use

On Windows, Rust protects the refresh token with the Windows Data Protection API and stores the encrypted value in the application configuration directory. The access token remains in memory.

Non-Windows builds use a plain-file fallback for development. They are not a supported release target.

## ADR-008: Send playback commands to Cassette's device

**Status:** In use

The Web Playback SDK registers Cassette as a Spotify Connect device. Playback commands include that device ID.

When Spotify reports that no active playback device is available, Cassette transfers playback to its own device and retries the command once. The app does not silently send commands to whichever device happens to be active.

The provider uses SDK events for playback state. A local timer updates the visible progress between events, and a slower check can detect playback moving to another device.

## ADR-009: Sort search results locally

**Status:** In use

Spotify search does not provide the sorting choices shown in Cassette. Cassette sorts the results it has already received, without mutating the original response.

Search requests use the current Spotify result limit of ten items per type and advance through pages with offsets. Sorting does not trigger another request.
