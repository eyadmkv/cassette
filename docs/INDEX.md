# Documentation

Everything I wrote down about Cassette: what it is for, how it is put together, how it looks, how it talks to Spotify, and how it gets built.

## The documents

| Document | What is in it |
|---|---|
| [Product brief](PRODUCT_BRIEF.md) | The idea, the audience, the principles |
| [PRD](PRD.md) | Scope, requirements, release criteria |
| [Design direction](DESIGN_DIRECTION.md) | The visual language and the layout |
| [Design system](DESIGN_SYSTEM.md) | Colours, type, spacing, components |
| [Screen specifications](SCREEN_SPECIFICATIONS.md) | Each screen, what it does |
| [Interaction specification](INTERACTION_SPEC.md) | Playback, controls, navigation, accessibility |
| [User flows](USER_FLOWS.md) | Setup, sign-in, listening, search, library |
| [Architecture](architecture.md) | The layers and where the code lives |
| [Technical decisions](TECHNICAL_DECISIONS.md) | Why the technology is what it is |
| [Spotify integration](SPOTIFY_INTEGRATION.md) | OAuth, playback, API limits, the policy |
| [Development](DEVELOPMENT.md) | Commands, CI, release provenance |
| [Asset guide](ASSET_GUIDE.md) | Fonts, artwork, icons, sound |
| [Quality checklist](QUALITY_CHECKLIST.md) | What to check before calling something done |
| [Roadmap](roadmap.md) | What is built and what is next |

## Which one wins

When two documents disagree, this is the order that settles it:

- What the product is for: the PRD.
- How it looks: design direction and design system.
- What a screen says and does: the screen and interaction specs.
- What runs where: architecture.
- What Spotify allows: Spotify integration.
- What is built right now: the roadmap and the README.

When something changes, the document changes in the same commit. A spec that describes last month's build is worse than no spec, because it is believed.
