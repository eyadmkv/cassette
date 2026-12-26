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
