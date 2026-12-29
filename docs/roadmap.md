# Roadmap

**Last reviewed:** 2026-12-29  
**Platform:** Windows x64  
**Where it stands:** 0.11.0 is published as a beta, and the release path now promotes the installer that CI built and tested rather than rebuilding one. Two things still block a Spotify-connected public release: Spotify's answer on the Developer Policy, and a real listening session on Windows. The local-file player is in the tree behind one flag and ships off.

Ordered by what blocks what. The priorities say how much something matters, not when it happens.

## Priority definitions

| Priority | Meaning |
|---|---|
| P0 · Release blocker | Must be resolved before a Spotify-connected public release. |
| P1 · Core | Required for a reliable daily-use client and a credible first release. |
| P2 · Quality | Improves the Windows desktop experience after the core player is stable. |
| P3 · Exploratory | Worth investigating only after the earlier work is complete. |

Something is done when the code, the tests, the documentation and the Windows behaviour have all been checked. A merged pull request and a green frontend build are not that.

## Current baseline

On the branch today:

- Tauri 2 desktop shell with a React and TypeScript interface.
- SVG cassette player with live track label, reel animation, and progress.
- First-run setup for a user-supplied Spotify Client ID.
- Authorization Code with PKCE, loopback callback, token refresh, and Windows DPAPI refresh-token storage.
- Web Playback SDK player registered as Cassette's own Spotify Connect device. Soloist was selected as a replacement and then withdrawn; it is dormant in the tree (ADR-010, withdrawn in cdcc8c1).
- Playback controls for play, pause, previous, next, seek, volume, shuffle, repeat, and queue insertion.
- Search for tracks, artists, albums, and playlists, with filters, local sorting, and pagination.
- Explore and Library views, plus album, artist, and playlist detail pages.
- Settings for connecting, disconnecting, and clearing the local session.
- Frontend and Rust test suites, CI checks, and Windows installer packaging.

Nobody has yet listened to this build on Windows with a Premium account. The DRM probe asks WebView2 whether it can reach a key system; it says nothing about whether Spotify streams.

## 0.11.0, shipped 2026-12-29

What a person gets in the download:

- The transport row on the Windows taskbar thumbnail.
- Liked songs as a record on the left and its list on the right.
- A heart that saves the playing track, on a list row and on the deck.
- A square art window that shows the whole cover.
- A crate that remembers the record you left.
- Lyrics with a source picker and word-by-word timing: Arabic lines keep their spaces, and a line reads in the direction of its own words.
- The hover panel beside a song row stays open while you reach for the heart, and the deck carries the same heart.
- The taskbar popup shows the tape rather than an empty shell.
- Scrollbars drawn by the app.
- Fixes: real collection counts, the scrolling playlists rack, the mini player on the monitor the click came from, readable small labels, the retry after a sign-in waiting for the rate limit, Discord replies read.

Built, and off by choice: **your own music**. In his words: "Your own music: a folder you choose, tags and artwork read properly, lyrics files beside a track, and everything playable offline - currently implemented but chosen to be off temporarily." The feature is implemented in the tree and read through `LOCAL_LIBRARY_ENABLED` in `src/lib/local/feature.ts`, where the flag is false. It is off because no track has been played from a local folder on a real Windows machine yet; turning it on is one line, once that has happened.

The phases below are the plan this release was cut against. Where they and the shipped list disagree, the shipped list is what happened.

## Phase 0 · Decide the Spotify integration and release model

**Priority: P0 · Start here**

These decide the architecture and whether a public release is possible at all. Player features can wait until they are answered.

### 0.1 Choose the playback engine

The decision is recorded in [ADR-010](TECHNICAL_DECISIONS.md#adr-010-spotify-soloist-is-the-playback-engine-withdrawn): Option B, Spotify Soloist, was selected on 28 Dec 2026 and withdrawn the same day by cdcc8c1, which left Soloist dormant and kept the SDK path. The app ships Option A, and the engine question is closed unless someone reopens it. Option B's analysis stays in the record as the comparison baseline.

**Option A: Keep the Web Playback SDK**

Validate the current implementation in a packaged Windows build, including real audio output, device registration, token refresh, and the current Spotify Developer Policy.

**Option B: Evaluate Spotify Soloist**

Spotify now provides Soloist, an official headless Spotify client for Windows x64. It can act as a Spotify Connect device and exposes a local WebSocket API for playback events, controls, and queue access.

Run the integration spike before closing this item:

- Confirm that Cassette can start, stop, monitor, and recover a Soloist process.
- Test the WebSocket protocol for playback state, metadata, controls, and queue access.
- Keep the WebSocket listener bound to 127.0.0.1. Spotify documents that the API has no built-in client authentication or browser-facing security protections.
- Design a safe setup for each user's own Soloist API key. Never commit, bundle, log, or share the key.
- Account for the fact that Soloist binaries must be downloaded from Spotify, must not be redistributed by Cassette, and expire 90 days after their build date.
- Test how Soloist installation and updates fit into Cassette's installer and first-run experience.
- Check whether this integration changes the applicable Spotify permissions or policy requirements. Do not assume it does.

**Exit condition:** a comparison of both approaches, a working technical spike for the selected direction, and an accepted architecture decision. Remove or clearly mark the unused playback path after the decision.

References:
- [Spotify Soloist overview](https://developer.spotify.com/personal/documentation/soloist)
- [Soloist features and WebSocket API](https://developer.spotify.com/personal/documentation/soloist/features)
- [Soloist authentication](https://developer.spotify.com/personal/documentation/soloist/concepts/authentication)
- [Soloist downloads and update policy](https://developer.spotify.com/personal/documentation/soloist/reference/downloads-and-updates)

### 0.2 Decide who the app is for

Spotify's Personal tier is for personal, non-commercial projects. It allows the app owner and up to five additional users. Business access is intended for public integrations and requires a registered business, verification, and approval.

Decide whether Cassette is:

- A personal project used with the developer's own Spotify app.
- A small private project where users are individually added to an app.
- A public application that needs an approved Business-tier integration.

Document the chosen audience, onboarding model, and distribution limits. The user-supplied Client ID flow must be evaluated against that decision.

**Exit condition:** a documented user and distribution model that fits the Spotify tier actually available to the project.

Reference: [Spotify access tiers](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers)

### 0.3 Resolve Spotify policy and branding requirements

The updated Developer Policy takes effect for existing developers on January 7, 2027. Two rules are particularly relevant to Cassette:

- Section III.6 restricts synchronizing sound recordings with visual media. The rotating reels and track-responsive cassette label need clarification.
- Section III.11 restricts products that replicate or replace a core Spotify experience without prior written permission. Cassette is a standalone Spotify player, so this needs a clear answer.

Before distribution, also complete the applicable requirements for:

- Spotify attribution and branding when displaying Spotify content.
- Links from metadata and artwork back to the relevant Spotify content.
- Showing relevant cover art, metadata, and attribution during streaming.
- A public privacy policy explaining how Spotify user data is collected, used, and shared.
- Any written approvals required for the chosen playback SDK and distribution model.

Keep written responses and decisions with the project records. If the required permission is unavailable, decide whether to change the product or stop the Spotify-connected release.

**Exit condition:** the project owner has documented a compliant distribution path and obtained any required written approval. Until then, do not publish a Spotify-connected release.

References:
- [Spotify Developer Policy](https://developer.spotify.com/policy)
- [Spotify Developer Terms](https://developer.spotify.com/terms)
- [Spotify Web Playback SDK legal requirements](https://developer.spotify.com/documentation/web-playback-sdk)
- [Spotify's December 2026 developer update](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers)

### 0.4 Verify a real Windows listening session

Once the playback-engine decision is made, run a manual test on a clean Windows 10 or 11 x64 machine with the required Spotify account.

For the Web Playback SDK path, verify:

- Client ID setup and exact redirect registration.
- Browser authorization, callback, cancellation, timeout, and retry.
- Refresh-token restoration after restarting Cassette.
- Cassette device registration and transfer from another Spotify device.
- Audible playback, pause/resume, previous/next, seek, volume, shuffle, repeat, and queue insertion.
- Behavior after network loss, token expiry, device disconnect, and Spotify API errors.
- Disconnect and local credential removal.

For a Soloist path, test the equivalent playback and recovery flows, plus API-key setup, Soloist startup and shutdown, WebSocket reconnection, and expired-build handling.

Record the Windows version, Spotify account tier, selected engine, build identifier, test results, and unresolved failures.

**Exit condition:** the packaged application completes the full sign-in and playback journey on a real Windows machine. A DRM probe or a successful installer build is not a substitute.

### 0.5 Make release artifacts traceable

The Checks workflow already builds an installer and records source commit, source tree, and checksums. The tag workflow currently rebuilds the installer, which produces a different binary from the artifact reviewed on the feature branch.

The release process needs to:

1. Finds the successful Windows artifact produced from the exact reviewed commit.
2. Downloads that artifact instead of rebuilding the application.
3. Verifies the manifest's source commit and source tree against the tag target.
4. Recalculates and verifies each installer's SHA-256 checksum.
5. Creates a draft release using those exact installer files.
6. Fails the release job if the artifact is missing, expired, or does not match the tagged source.

After merging, verify that the main tree matches the reviewed tree. A merge commit is acceptable when the tree is identical. Do not squash or rebase the tested commits under the current provenance requirement.

Also test install, launch, upgrade, and uninstall on a clean Windows environment. Decide whether to sign the installer before public distribution.

**Exit condition:** the draft release contains the exact installer artifact that was manually tested and reviewed, with a matching provenance manifest.

## Phase 1 · Stabilize the core player

**Priority: P1 · Required for a reliable first release**

### 1.1 Serialize playback commands

The playback provider can receive closely spaced commands that each attempt to activate Cassette's device. Add a single command coordinator.

- Prevent duplicate concurrent device transfers.
- Queue or reject conflicting transport commands predictably.
- Keep the UI responsive while a command is pending.
- Reconcile the final state from the SDK or selected playback engine.
- Define what happens when a command times out or the device disappears.

**Acceptance:** rapid repeated clicks and overlapping commands do not create conflicting transfers or leave the player showing an unconfirmed state.

### 1.2 Make search pagination resilient

Search debounces input and asks for ten results a page. What is left is the edges:

Done on the branch: a stale page from an older query is dropped, appended items are deduplicated by URI, and a page that brings nothing new ends the list. Still open:

- Ignore results from an older query after the user has typed a newer one.
- Prevent duplicate requests for the same page.
- Deduplicate appended items by stable Spotify URI or ID.
- Handle empty pages, changing totals, repeated offsets, and rate limits.
- Keep the selected result filter and sort order predictable when the query changes.
- Make the end of the result list explicit.

Deduplication should prevent repeated rows, while the UI should remain honest that offset pagination cannot guarantee a stable snapshot when Spotify's result order changes between requests.

**Acceptance:** tests cover rapid query changes, overlapping page requests, duplicate items, empty pages, and rate-limit responses.

### 1.3 Paginate library and detail collections

The catalog layer supports offset-based reads, but the current screens show only the first page for several collections.

Add incremental loading or pagination for:

- Playlists.
- Saved albums.
- Followed artists.
- Liked tracks.
- Album tracks.
- Artist albums.
- Playlist items.

Show the loaded count and total where Spotify supplies them. Include loading-more, retry, and end-of-list states.

**Acceptance:** users can reach all available items in a collection without silently stopping at the first 50.

### 1.4 Harden authentication and credential lifecycle

The port fallback and the OAuth state checks now have regression tests. What still needs cases, manual or automated:

- Wrong or missing OAuth state.
- Reused or expired authorization attempts.
- Malformed and irrelevant callback requests.
- Port fallback and listener cancellation.
- Browser launch failure and authorization denial.
- Refresh-token rotation and invalid grants.
- Corrupt, inaccessible, or missing DPAPI data.
- Disconnect while a refresh or player initialization is active.

Do not expose token values to the React UI or logs.

**Acceptance:** every failure returns to a recoverable state, and no stale session is shown as connected.

### 1.5 Improve API error handling

Keep error behavior consistent across search, browsing, and playback.

- Explain authorization, Premium, missing-scope, offline, rate-limit, and unavailable-device errors.
- Respect Spotify's Retry-After value.
- Avoid retry loops.
- Add request cancellation where it helps search and screen navigation.
- Keep API response parsing defensive when optional Spotify fields are missing.

**Acceptance:** every common API failure has a tested error mapping and a useful user-facing recovery action.

### 1.6 Accessibility and layout verification

Test the packaged application with keyboard-only navigation and a screen reader.

- Give every transport action a meaningful accessible name.
- Ensure sliders report useful values and support keyboard input.
- Make connection and playback changes readable without relying on color or animation.
- Check focus order, focus visibility, and form error announcements.
- Verify reduced-motion behavior.
- Check 900 × 640, 1280 × 800, and common Windows display scaling.

**Acceptance:** core setup, search, browsing, and playback tasks can be completed using the keyboard, and no important control is clipped at the minimum supported window size.

### 1.7 Establish performance baselines

Measure the packaged app on the same Windows machine in these states:

- Just launched and idle.
- Connected and idle.
- Playing music.
- Browsing and searching.
- After 30 minutes of use.

Record startup time, idle and active memory, CPU use, and UI responsiveness. Compare against Spotify's desktop client only under the same test conditions. Set targets after collecting a baseline.

**Acceptance:** measurements and test conditions are documented. Do not claim a memory or performance advantage without repeatable measurements.

### 1.8 Ship auto-update with signed manifests

Cassette 0.1.0 installs once and then never learns that a newer build exists. Add automatic updates: a fix should reach installed copies without asking anyone to download an installer again. This is P1, not polish, because a client nobody can update is a client that cannot be supported.

- Use Tauri's updater plugin, `tauri-plugin-updater` in Rust and `@tauri-apps/plugin-updater` in the interface, instead of a hand-written downloader.
- Generate the signing key once with `tauri signer generate`. The public key goes in `tauri.conf.json` under `plugins.updater.pubkey` and is committed; the private key never enters the repository, the CI logs or the installer, and its storage location is recorded somewhere other than this repository. Tauri refuses an update whose signature does not match, and an app that loses the private key can never be updated again, so the key has to outlive the machine that made it.
- Turn on `bundle.createUpdaterArtifacts` so each Windows build emits the NSIS and MSI bundles with a `.sig` file beside each one.
- Check on launch and on a timer while the app runs, plus a manual check in Settings. Show the version, the notes and the download progress, and let the user choose when to restart: Windows ends the process when the install step runs, so an update can never be applied silently in the middle of playback.
- Have the release workflow publish the static update manifest beside the installer: `version`, `notes`, `pub_date`, and `platforms["windows-x86_64"]` with `url` and `signature` taken from the `.sig` file. The manifest and the bundle it points at must appear together; a manifest published before its installer offers a version that cannot be downloaded.
- Keep the stored Spotify session through an upgrade. The refresh token lives in the app config directory under DPAPI, and the updater must not clear it.

**Acceptance:** an installed 0.1.0 updates itself to a later build from the published manifest on a clean Windows machine, the stored session survives the upgrade, and a manifest signed with a different key is refused.

## Phase 2 · Improve everyday listening

**Priority: P1/P2 · Build after Phase 1**

### 2.1 Add a queue panel

Queue insertion already exists. Give users visibility into the listening queue.

- Show the current track and upcoming tracks.
- Add tracks and albums to the queue from search and library screens.
- Provide a clear indication when an item has been queued.
- Refresh queue state from the selected playback engine.
- Add play-next or queue editing only where the chosen Spotify interface explicitly supports it.

Do not promise queue reordering or removal until the chosen API supports those operations.

**Acceptance:** queue contents stay in sync with the active player and queue actions have clear confirmation and error states.

### 2.2 Add library actions

Consider save/unsave track, save/remove album, and follow/unfollow artist actions, subject to current Spotify API access and the selected developer tier.

- Request only the write scopes needed for actions that ship.
- Show the user's current saved/followed state.
- Confirm the result from Spotify before updating the interface.
- Explain unavailable permissions without breaking browsing.

**Acceptance:** each action works against a real account, survives a reload, and has tests for denied permissions and API failures.

### 2.3 Improve track and collection navigation

- Preserve a clear route back from album, artist, and playlist pages.
- Make current-track selection visible in track lists.
- Add useful sort options to library collections where the source data supports them.
- Keep artwork, metadata, and Spotify attribution compliant.
- Handle unavailable or partially populated Spotify content gracefully.

**Acceptance:** browsing remains predictable across long collections and missing metadata.

### 2.4 Add a compact player

Provide an optional compact layout for users who want playback controls visible while using other applications.

Include track identity, play/pause, previous/next, and progress. Keep the full cassette view available as the primary experience.

**Acceptance:** the compact mode uses the same playback state and controls as the main player, without starting a second player instance.

## Phase 3 · Windows desktop integration

**Priority: P2 · After core stability**

### 3.1 Windows media controls

Integrate with Windows media transport controls so play/pause, previous, and next work from supported keyboards, headphones, and system surfaces.

Publish current track metadata and artwork only where Windows APIs and Spotify's display rules allow it.

**Acceptance:** Windows media controls and the Cassette UI remain synchronized during playback, pause, track changes, and disconnect.

### 3.2 System tray and window behavior

- Add an optional system tray entry.
- Define what closing the window does: exit or minimize to tray.
- Support restoring the main window from the tray.
- Remember window size and position.
- Keep startup behavior opt-in.

**Acceptance:** the app does not unexpectedly keep running in the background, and users can always find and exit it.

### 3.3 Notifications and shortcuts

- Offer optional track-change notifications.
- Add configurable application shortcuts where there is a clear need.
- Avoid stealing shortcuts from text fields or Windows accessibility features.
- Keep existing Space and Ctrl + Arrow shortcuts documented.

**Acceptance:** notifications can be disabled and shortcuts can be changed without conflicting with core controls.

### 3.4 Appearance

- Add a dark theme that is designed as a complete palette.
- Keep the cassette's material identity in both themes.
- Add a preference for reduced motion if the system setting alone is insufficient.
- Consider a compact/large layout preference.

**Acceptance:** both themes pass contrast checks and preserve the same hierarchy and control behavior.

### 3.5 Installer and upgrade experience

- Evaluate Windows code signing.
- Make install, upgrade, and uninstall behavior predictable.

The updater itself is 1.8. This item covers the installer behavior around it.

**Acceptance:** a documented upgrade path works on a clean Windows machine. Updates never overwrite user data or install an unverified binary.

## Phase 4 · Longer-term ideas

**Priority: P3 · Conditional**

These ideas should only be scheduled after the core product is stable and the Spotify integration is approved.

### 4.1 Mixtapes

Give selected playlists a more personal cassette presentation, with custom labels and local notes. Keep the distinction between a local Cassette collection and a Spotify playlist clear.

Do not build playlist editing until the selected Spotify tier and API support it.

### 4.2 Multiple playback engines

Keep the playback provider boundary clean if there is a real second engine to support. Do not build a general plugin system just in case.

The first engine decision in Phase 0 should determine whether the Web Playback SDK or Soloist is the primary integration.

### 4.3 Cross-platform support

Consider Linux and macOS only after the Windows release process and playback integration are stable. Each platform needs its own credential storage, packaging, runtime tests, and support plan.

## Explicitly out of scope

- Downloading or caching Spotify audio for offline playback.
- Lyrics integration or combining Spotify streams with content from another service.
- Crossfade, remixing, or mixing Spotify recordings.
- Recommendations or analysis derived from listening data.
- Social feeds, public profiles, and chat.
- A Cassette backend or account system without a concrete requirement.
- Telemetry by default.

Each of these adds licensing, privacy, policy or maintenance weight that the player does not need.

## Release gates

A Spotify-connected public release requires all of the following:

- [ ] Playback engine and distribution model selected and documented.
- [ ] Spotify account tier and access limits confirmed for the intended audience.
- [ ] Required Developer Policy questions resolved, including written approval where needed.
- [ ] Required Spotify attribution, links, and privacy policy in place.
- [ ] OAuth and real audio playback tested in the packaged Windows application.
- [ ] Install, upgrade, and uninstall tested on a clean Windows system.
- [ ] P0 reliability and accessibility checks complete.
- [ ] Installer built from the reviewed source tree and verified by SHA-256.
- [ ] Release attaches the exact tested installer artifact.
- [ ] README and documentation match the release.

A green CI run, a successful build and a clean DRM probe are none of them proof that these are met.
