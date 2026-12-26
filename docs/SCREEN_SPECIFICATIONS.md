# Screen Specifications

These specifications describe intended product behavior and layout. They are implementation targets, not a claim that every screen exists in the current prototype.

## 1. Application shell

**Purpose:** Provide stable navigation and consistent desktop structure.

### Layout
- Left sidebar with Cassette wordmark, primary navigation, and connection status.
- Main content region with a contextual heading and active screen.
- Window title remains "Cassette".
- Keep the sidebar visually quiet so the main cassette deck remains dominant.

### Navigation
- Now Playing.
- Library.
- Mixtapes.
- Search.
- Settings.

Albums and Artists may be nested inside Library if that makes the first release simpler. Do not add navigation items that lead to empty, non-functional screens.

### States
- Connected.
- Disconnected.
- Loading connection.
- Provider unavailable.
- Error with a clear retry or settings action.

## 2. First launch / connect

**Purpose:** Explain what Cassette does and let the user connect Spotify.

### Content
- Cassette identity and a concise description.
- Explanation of the Spotify Premium requirement if the chosen playback SDK requires it.
- Primary action: Connect Spotify.
- Secondary action: Explore demo, clearly labeled as a non-streaming preview.
- Short privacy explanation: Cassette does not need the user's Spotify password.

### Behavior
- External/system-browser authorization where required by the selected flow.
- Show authorizing state and allow safe cancellation.
- Do not display connected state until the callback and token exchange succeed.
- Error states explain the reason and next step.

## 3. Now Playing

**Purpose:** Make the current listening session feel like using a physical cassette deck.

### Hierarchy
1. Main application header.
2. Page heading.
3. Large cassette deck.
4. Track timeline.
5. Transport controls.
6. Supporting artwork and track metadata.
7. Optional queue or next-up details, only if it does not crowd the deck.

### Cassette behavior
- Label title and artist update from the current track.
- Optional side/track labeling can be decorative, but never invent physical tape duration or recording details as factual playback metadata.
- Reels rotate only while actual playback state is playing.
- The cassette should not jump or scale dramatically on track changes.
- A fallback label appears when no track is active.

### Controls
- Previous track.
- Play/pause.
- Next track.
- Progress and seek when supported.
- Volume only when provider capability supports it.
- Output device selection only if supported and useful.

### States
- Disconnected: visible connect action.
- Connected, idle: cassette with empty label and "Nothing playing".
- Loading: subtle, localized progress state.
- Playing: label populated, reels moving.
- Paused: label populated, reels stopped.
- Buffering/starting: pending state distinct from confirmed playback.
- Error: concise message and recovery action.

## 4. Library

**Purpose:** Browse the user's saved music without reproducing Spotify's exact interface.

### Layout
- Page title and optional search/filter.
- Artwork-led but restrained rows or grid.
- Clear distinction between albums, artists, and playlists.
- Sort order should be predictable and easy to understand.

### States
- Loading.
- Populated.
- Empty library.
- Offline.
- Permission missing.
- Rate limited.
- Error with retry.

## 5. Mixtapes

**Purpose:** Give playlists a more personal, physical presentation.

### Product definition
A mixtape is Cassette's presentation metaphor for a playlist or curated set. Its cover/label can use playlist artwork or a generated local label treatment. Do not imply a custom Cassette mixtape is a Spotify playlist unless it has actually been created or mapped through permitted Spotify APIs.

### Layout
- Mixtape cover/label.
- Name and description.
- Track count and total duration only when the source data is available and permitted.
- Ordered track list.
- Play action.
- Edit actions only if the backing playlist can be edited through current API permissions.

## 6. Album and artist detail

- Use clear page hierarchy and source artwork.
- Show title, artist, year, and track list only when metadata is available.
- Provide play actions only when supported.
- Avoid adding speculative biography, editorial copy, ratings, or listening statistics.

## 7. Search

- Search input with clear keyboard shortcut only after one is assigned.
- Search results grouped by type if supported.
- Clear result type labels.
- Loading, no results, offline, rate limit, and error states.
- Do not send a request on every keystroke without debounce and cancellation.

## 8. Settings

### Sections
- Spotify connection and account state.
- Appearance/theme.
- Playback preferences.
- Desktop behavior and shortcuts.
- Privacy and local data.
- About and version.

### Disconnect
- Explain that local authorization data will be removed.
- Confirm destructive disconnect action.
- Clear local tokens and return to disconnected state.
- Never imply that disconnecting Cassette cancels a Spotify subscription.

## 9. Window and scaling behavior

- Reference size: 1280 × 800.
- Minimum target: 900 × 640.
- At minimum size, keep the transport controls and current-track identity visible.
- Prefer reflow and reducing secondary metadata to horizontal clipping.
- Validate 100%, 125%, and 150% Windows scaling.
