# Product Requirements Document

**Product:** Cassette  
**Platform:** Windows desktop first  
**Status:** Product definition for implementation  
**Current build:** Spotify client with bring-your-own-Client-ID sign-in, the Web
Playback SDK as its own device, multi-type search, and library browsing. Windows
installers are built by CI. Playback audio is unverified without a Premium account;
see `SPOTIFY_INTEGRATION.md` section 9.

## 1. Problem

Most desktop music interfaces prioritize content density and navigation. They provide access to music but rarely create a distinct listening atmosphere. Cassette should make the Now Playing experience feel like using a physical music object while keeping the convenience expected from a modern desktop application.

## 2. Product goal

Build a polished Windows desktop music client where the cassette deck is the central expression of playback, Spotify supplies the user's music, and the rest of the interface stays calm, clear, and practical.

## 3. Success criteria

The first usable release should let a Spotify Premium user:

- Install and launch Cassette on Windows.
- Understand the connection state and connect their Spotify account through an approved OAuth flow.
- See the current track, artist, album, artwork, and playback progress.
- Play, pause, skip, return to the previous track, and seek when supported by the selected Spotify integration.
- See the cassette label update when the track changes.
- See reel animation match actual playback state.
- Browse a useful subset of their library.
- Disconnect their account and clear locally stored authentication data.
- Use the core player with a keyboard and assistive technology.

The build must remain honest when Spotify access, scopes, account tier, network, or device availability prevents an action.

## 4. Target user and core job

**Primary user:** A Windows listener who already uses Spotify and values a distinctive, carefully crafted desktop experience.

**Core job:** "When I sit down at my PC to listen to music, give me a music player that feels personal and enjoyable to look at without slowing down or getting in the way."

## 5. Product scope

### P0: Required for the first functional release

- Windows installation and reliable launch.
- Application shell, navigation, and settings entry point.
- Spotify connection flow using an approved public-client authentication architecture.
- Explicit connection states: disconnected, authorizing, connected, refreshing, expired, restricted, and failed.
- Now Playing view with real track metadata.
- Cassette label bound to the actual current track.
- Cassette reel motion bound to actual playback state.
- Playback controls for operations supported by the approved Spotify integration.
- Progress display and seeking where supported.
- Clear errors and recovery paths.
- Secure token lifecycle and disconnect/revoke handling.
- Keyboard-accessible player and navigation.
- Reduced-motion behavior.
- Honest demo mode for development only, clearly separated from connected playback.

### P1: Core library experience

- Browse saved tracks.
- Browse albums and artists.
- Browse the user's playlists.
- Search the available Spotify catalog and/or user's library according to permitted API capabilities.
- Mixtape-style presentation for selected playlists.
- Empty, loading, offline, rate-limited, and no-results states.
- Remember non-sensitive app preferences.

### P2: Desktop polish

- Windows media transport controls and media keys.
- System tray behavior if it improves the user workflow.
- Global keyboard shortcuts with conflict-safe defaults.
- Dark theme.
- Window state persistence.
- Installer polish, application icon, and update strategy.
- Additional playback-provider capability only if it can be supported without compromising the core experience.

## 6. Explicit non-goals

- Building a music hosting or streaming backend.
- Downloading or storing Spotify audio.
- Replacing Spotify's catalog, licensing, billing, or subscription.
- Asking for Spotify passwords or Client Secrets.
- Social features, public profiles, comments, feeds, or chat.
- AI recommendations or AI-generated music.
- Cross-platform parity during the first Windows release.
- Building a complex plugin system before a second provider exists.
- Adding a database before persistent data requirements justify one.

## 7. Key user journeys

### First launch

1. User opens Cassette.
2. Cassette shows a short welcome screen with the product identity and a clear explanation of the Spotify requirement.
3. User can connect Spotify or enter a clearly marked demo mode.
4. Authentication takes place through the approved OAuth flow.
5. Cassette shows a connected state only after receiving and validating a usable authorization result.
6. User lands on Now Playing with a useful empty or current-track state.

### Listening

1. User opens Now Playing.
2. Cassette displays current track metadata and artwork.
3. User presses play or pause.
4. The command is sent through the playback provider.
5. The UI reflects confirmed provider state, with immediate pending feedback if needed.
6. Reels move only while actual playback is active.
7. On track change, the printed label updates with a restrained transition.

### Browsing the library

1. User selects Library, Playlists, Albums, or Artists.
2. Cassette shows loading feedback and a calm content layout.
3. Selecting a playable item sends the supported action to Spotify.
4. The Now Playing state updates from provider events or a confirmed snapshot.

### Disconnecting

1. User opens Settings and chooses Disconnect Spotify.
2. Cassette explains what local authentication data will be removed.
3. User confirms.
4. Cassette clears stored tokens and connection state.
5. The UI returns to the disconnected state.

## 8. Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-001 | The app launches into a designed, useful state without requiring a connection. | P0 |
| FR-002 | The user can initiate and cancel Spotify authorization. | P0 |
| FR-003 | The app shows accurate authentication and connection states. | P0 |
| FR-004 | Current track metadata updates from the playback provider. | P0 |
| FR-005 | Cassette label shows the current track and artist. | P0 |
| FR-006 | Reel animation follows confirmed playing/paused state. | P0 |
| FR-007 | Playback commands expose pending, success, and failure feedback. | P0 |
| FR-008 | Progress and seeking reflect provider state and capability. | P0 |
| FR-009 | User can disconnect and remove locally stored tokens. | P0 |
| FR-010 | User can browse playlists and saved library content where permitted. | P1 |
| FR-011 | User can browse albums and artists. | P1 |
| FR-012 | User can search with clear empty and error states. | P1 |
| FR-013 | Non-sensitive preferences persist between launches. | P1 |
| FR-014 | Windows media controls map to provider commands. | P2 |

## 9. Non-functional requirements

### Performance

- Cold launch should feel immediate on a typical supported Windows PC.
- Keep the initial interface lightweight and avoid large animation or UI dependencies without a clear benefit.
- Avoid continuous high-frequency React renders for the playback progress indicator.
- Animate only while the relevant motion is visible and playback is active.
- Avoid polling more frequently than the provider requires.
- Do not block the UI thread with native or CPU-heavy work.

### Reliability

- A network failure must not crash the desktop shell.
- Expired authorization and API rate limits must be recoverable.
- Provider errors must be mapped to user-understandable messages.
- The app must remain navigable while metadata is loading.

### Security and privacy

- No Spotify password collection.
- No Client Secret in the distributed app.
- Use PKCE for public desktop authorization when required by Spotify's current guidance.
- Store refresh tokens only through an appropriate OS-backed secure-storage mechanism after threat-model review.
- Do not log tokens, authorization codes, or private user data.
- Request the minimum scopes required for the shipped features.
- Do not add telemetry or analytics by default. Any future diagnostic collection must be explicit, documented, and privacy-conscious.

### Accessibility

- Keyboard access to all primary controls.
- Visible focus indicators.
- Accessible names for icon-only controls.
- Tooltips for unfamiliar physical metaphors.
- Text contrast suitable for normal reading.
- Reduced-motion support.
- Do not communicate playback state with color or animation alone.

## 10. Constraints and dependencies

- Spotify is an external platform and may change API availability, authorization requirements, quotas, supported endpoints, and developer tiers.
- Playback through Spotify's Web Playback SDK requires Spotify Premium.
- The Web Playback SDK is a JavaScript browser-side SDK. Its behavior inside the Tauri Windows WebView2 runtime must be proven in a small technical spike.
- The user-provided Client ID idea is not approved for implementation until it is checked against Spotify's current terms. See `SPOTIFY_INTEGRATION.md`.
- Windows WebView2 availability and Tauri's Windows build prerequisites are part of installation planning.

## 11. Release acceptance criteria

A release candidate is not ready until:

- A clean Windows build succeeds.
- The app launches and remains responsive.
- The approved OAuth path works end-to-end.
- Premium requirement and unsupported account/device states are communicated accurately.
- Playback state, track metadata, and reel motion remain synchronized.
- No secrets or tokens appear in logs or source control.
- Disconnect removes local authentication data.
- Main tasks are keyboard operable.
- Reduced-motion mode stops or simplifies decorative animation.
- README and user-facing setup instructions match the actual build.
- All known Spotify Platform restrictions are reviewed against the current official documentation.
