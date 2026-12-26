# Spotify Integration

**Status:** Research and compliance gate. Do not implement a production integration until the current Spotify terms and access tier have been checked.

**Implemented (development only, untested):** PKCE sign-in with a developer Client ID from `VITE_SPOTIFY_CLIENT_ID`, redirect `http://127.0.0.1:1420/`, token in memory only. It controls an open Spotify app through the Web API (Spotify Connect), not the Web Playback SDK. Packaged builds cannot connect. The compliance gates below still apply before release.

## 1. Intended role

Spotify is the initial music provider for Cassette. Cassette supplies the desktop experience; Spotify supplies the user's account, catalog, and playback capabilities.

Cassette does not host, download, re-encode, or redistribute Spotify audio.

## 2. Playback approach to validate

The Spotify Web Playback SDK is a client-side JavaScript library that creates a Spotify Connect device in a supported browser runtime. Spotify documents support for Microsoft Edge on desktop and requires Spotify Premium for its Web Playback SDK.

Potential implementation path:
1. Complete a technical spike that loads the SDK inside the actual Tauri Windows WebView2 window.
2. Confirm authorization and token handoff using Authorization Code with PKCE.
3. Initialize the SDK only after authorization and verify that the app registers as a Connect device.
4. Confirm track metadata and playback state events.
5. Test device transfer, Premium gating, no active device, pause/resume, seeking, volume, and token refresh.
6. Keep the integration behind `PlaybackProvider`.

Do not assume that browser support automatically guarantees compatibility in every WebView2 configuration. Prove the runtime path before designing the rest of the application around it.

## 3. Authentication and credentials

- Treat Cassette as a public desktop client.
- Do not ask for Spotify passwords.
- Do not include a Client Secret in the application, installer, frontend bundle, repository, or user configuration.
- Use Authorization Code with PKCE when supported and required for a public client.
- Validate state and callback data.
- Use short-lived access tokens and refresh according to Spotify's current flow.
- Keep long-lived tokens in OS-backed secure storage through the Rust layer.
- Never log authorization codes, access tokens, refresh tokens, or raw auth responses.
- Request only the scopes required by implemented features.
- Provide a real disconnect path that clears locally stored credentials.

## 4. User-provided Client ID proposal

The original product idea considered asking each user to create a Spotify Developer app and paste their Client ID into Cassette.

**This is not an approved implementation decision.** Spotify's current Developer Terms describe each Security Code as belonging to an SDA, require a separate Security Code for each SDA, and say an SDA may not use more than one Security Code. The current policy also includes rules around how these codes are embedded and protected.

Before implementing a BYO Client ID setting, obtain a clear interpretation from Spotify for this exact distribution model. Do not assume that asking every user for their own Client ID makes the distributed Cassette application compliant.

Until this question is resolved:
- Do not add a Client ID field to the production onboarding flow.
- Do not support arbitrary per-user client IDs in the provider.
- Keep the OAuth configuration injectable for local development and test environments only.
- Do not embed any Client Secret.
- Record the final approved app-registration and distribution model in this document before shipping.

## 5. Premium requirement

Spotify's Web Playback SDK documentation states that Spotify Premium is required. If Cassette uses this SDK, communicate that requirement before connection and show a recoverable account-restriction state when the SDK reports that playback cannot be used.

Do not assume Premium is required for every Spotify metadata endpoint or every possible future provider. Describe it specifically as a requirement of the chosen playback path.

## 6. Capability model

The UI should not assume every operation is available. Represent provider capabilities explicitly, for example:
- Can start/resume playback.
- Can pause.
- Can skip forward/backward.
- Can seek.
- Can set volume.
- Can read current track.
- Can browse library.
- Can search catalog.

A disabled control should explain why it is unavailable when that reason is useful to the user.

## 7. Error mapping

| Provider condition | User-facing meaning | Recovery |
|---|---|---|
| Not authorized | Spotify is not connected | Connect Spotify |
| Token revoked/expired | Connection needs renewal | Reconnect |
| Premium restriction | Playback requires Premium for this player | Explain requirement |
| No active device | Spotify has no available playback device | Retry device initialization or choose a supported device |
| SDK not ready | Player is still starting | Keep loading state; allow retry |
| Network failure | Spotify could not be reached | Retry when online |
| Rate limit | Spotify temporarily limited requests | Respect retry guidance and back off |
| Missing scope | Cassette lacks permission for this action | Reauthorize with the required scope |
| Unsupported operation | Spotify does not allow this action in the current state | Explain and leave the rest of the UI usable |

## 8. Official references

Check these sources at implementation time. They can change:

- Spotify Apps: https://developer.spotify.com/documentation/web-api/concepts/apps
- Spotify Authorization: https://developer.spotify.com/documentation/web-api/concepts/authorization
- Spotify Web Playback SDK: https://developer.spotify.com/documentation/web-playback-sdk
- Spotify Web Playback SDK getting started: https://developer.spotify.com/documentation/web-playback-sdk/tutorials/getting-started
- Spotify Developer Terms: https://developer.spotify.com/terms
- Spotify Developer Policy: https://developer.spotify.com/policy
- Spotify developer access update: https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security

**Last reviewed:** 2026-12-26. Re-check the official terms, API access tier, quota, allowed use, and SDK requirements before release.
