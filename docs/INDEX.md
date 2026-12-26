# Cassette Documentation

This folder contains the product definition and implementation handoff. Start at the root `CLAUDE.md` when using Claude Code.

## Read in this order

| Order | Document | Purpose |
|---:|---|---|
| 1 | [Product brief](PRODUCT_BRIEF.md) | What Cassette is and the experience it should create |
| 2 | [PRD](PRD.md) | Goals, users, functional requirements, priorities, and acceptance criteria |
| 3 | [Design direction](DESIGN_DIRECTION.md) | Visual concept, materials, hierarchy, and motion character |
| 4 | [Design system](DESIGN_SYSTEM.md) | Color, typography, spacing, shape, components, and accessibility |
| 5 | [Screen specifications](SCREEN_SPECIFICATIONS.md) | Intended content and states for each screen |
| 6 | [Interaction specification](INTERACTION_SPEC.md) | Playback, reel motion, controls, and feedback behavior |
| 7 | [User flows](USER_FLOWS.md) | Core task paths |
| 8 | [Architecture](architecture.md) | Frontend, Rust, Tauri, provider boundaries, and state ownership |
| 9 | [Technical decisions](TECHNICAL_DECISIONS.md) | Why the stack and architecture were selected |
| 10 | [Spotify integration](SPOTIFY_INTEGRATION.md) | Authentication, playback, Premium, compliance gates |
| 11 | [Development guide](DEVELOPMENT.md) | Local setup and verification commands |
| 12 | [Asset guide](ASSET_GUIDE.md) | SVG, fonts, artwork, icons, and licenses |
| 13 | [Quality checklist](QUALITY_CHECKLIST.md) | Definition of done and release review |
| 14 | [Roadmap](roadmap.md) | Implementation phases |

## Source of truth

- The PRD owns product scope and feature requirements.
- Design Direction and Design System own visual decisions.
- Screen Specifications and Interaction Specification own intended UI behavior.
- Architecture and Technical Decisions own code boundaries.
- Spotify Integration owns service-specific constraints, subject to current official Spotify terms.
- Roadmap tracks progress. Update it when implementation changes.
- README is the public-facing overview and must describe the actual implementation accurately.

## Working rule

When implementation changes a requirement or design decision, update the relevant document in the same change. Do not let the documentation describe a feature that is only mocked.
