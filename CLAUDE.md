# Claude Code Instructions

You are working on **Cassette**, a Windows-first desktop music player with an analog cassette-deck identity.

## Read these documents first

Read these before making product, architecture, or visual decisions:

1. `README.md` for the repository overview and commands.
2. `docs/INDEX.md` for the complete documentation map.
3. `docs/PRODUCT_BRIEF.md` for product identity and principles.
4. `docs/PRD.md` for scope, requirements, priorities, and acceptance criteria.
5. `docs/DESIGN_DIRECTION.md` for the visual direction.
6. `docs/DESIGN_SYSTEM.md` for tokens and component rules.
7. `docs/SCREEN_SPECIFICATIONS.md` and `docs/INTERACTION_SPEC.md` for screen and behavior details.
8. `docs/architecture.md` and `docs/TECHNICAL_DECISIONS.md` for implementation boundaries.
9. `docs/SPOTIFY_INTEGRATION.md` before touching authentication, API calls, or playback.
10. `docs/QUALITY_CHECKLIST.md` before calling work complete.

When documents disagree:
- Product scope: PRD.
- Visual decisions: Design Direction, then Design System.
- Runtime and code boundaries: Architecture, then Technical Decisions.
- Spotify platform behavior: current official Spotify documentation and terms. Never assume an old integration remains permitted.
- This file defines how you should work in the repository.

## Product identity

Cassette should feel like a thoughtfully designed physical cassette deck translated into a modern Windows music application. The cassette is the visual centre of the Now Playing experience. The interface should feel warm, deliberate, tactile, and quiet.

Do not turn it into a generic Spotify clone with a cassette illustration pasted on top. Do not make it look like a toy, a neon synthwave dashboard, a web template, or an AI-generated pile of effects.

## Technology boundaries

- Desktop shell and native integration: **Tauri 2 + Rust**.
- Interface: **React + TypeScript + CSS/SVG** inside the system WebView.
- Frontend toolchain: Vite.
- Spotify integration: isolated behind a provider boundary.
- Keep the frontend in charge of rendering and interaction. Use Rust for native capabilities, secure OS integration, and work that benefits from native execution.
- Do not rewrite the application entirely in Rust or introduce Electron.
- Do not add a server, database, state library, animation package, or UI framework without a concrete requirement.
- Keep TypeScript strict. Avoid `any` unless there is a documented reason.
- Keep Tauri capabilities and permissions minimal.

## Non-negotiable product and security rules

- Never ask for, store, log, or commit a user's Spotify password.
- Never distribute or commit a Spotify Client Secret.
- Use a public-client OAuth flow such as Authorization Code with PKCE when appropriate.
- Treat user-supplied Client ID support as a compliance question, not an approved design. Follow `docs/SPOTIFY_INTEGRATION.md`.
- Never label demo state as real playback or show fake Spotify connection success.
- Keep tokens out of browser local storage. The refresh token lives in Windows DPAPI through the Rust layer; the access token stays in memory. The Spotify Client ID is public information, not a token, and is stored in local settings by design.
- Request the smallest required Spotify scopes.
- Do not download, cache, transform, or redistribute Spotify audio.
- Do not invent features, platform support, API access, or Spotify permissions.

## Visual quality bar

- Make the cassette object convincing through shape, depth, material, details, and precise typography.
- Use original geometry and visual language. References are inspiration, not assets to copy.
- Keep texture subtle. Avoid excessive noise, glow, gradients, glassmorphism, fake scratches, and unnecessary skeuomorphic controls.
- The cassette must remain legible at normal desktop sizes.
- Motion must communicate playback state and respect reduced-motion settings.
- Every interactive control needs a real action, accessible name, keyboard behavior, hover/focus/pressed/disabled states, and a tooltip where its purpose is not obvious.
- Make layouts work at the supported minimum window size. Do not fix visual problems by hiding meaningful content.

## Implementation workflow

1. Inspect the existing code before editing. The current app is a prototype, not a finished design.
2. Identify the smallest vertical slice that delivers visible, testable progress.
3. Preserve the provider abstraction. Keep product state out of large presentational components.
4. Use semantic components and CSS variables from the design system.
5. Add or update tests for non-trivial state, formatting, and provider behavior.
6. Run the relevant TypeScript, frontend build, Rust formatting, Rust checks, and tests when available.
7. Manually inspect the app at a normal desktop size and the minimum supported size.
8. Update documentation when decisions or behavior change.
9. Report what works, what remains mocked, what was tested, and any blockers.

## Current implementation status

Cassette is a working Spotify client behind a bring-your-own-Client-ID model: PKCE
sign-in over a loopback redirect, a refresh token in Windows DPAPI, the Web
Playback SDK as its own device, multi-type search with local sorting, and album,
artist and playlist views. The Windows installer is built by CI.

What is **not** verified, and must not be claimed: that audio actually plays (needs
a Spotify Premium account on Windows), that a real OAuth round trip completes in
the packaged app, and anything about Windows behaviour beyond the installer being
produced and the packaged app launching on a runner. Two Spotify Developer Policy
clauses are unresolved; see `docs/SPOTIFY_INTEGRATION.md`.
