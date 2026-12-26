# User Flows

## Flow 1: First launch

```text
Launch
  └── Welcome
      ├── Connect Spotify
      │   └── System authorization
      │       ├── Approved → Validate callback → Connected → Now Playing
      │       ├── Cancelled → Welcome
      │       └── Failed → Error → Retry
      └── Explore demo
          └── Demo Now Playing (no streamed audio)
```

### Requirements
- Explain the Premium requirement only if the selected playback method requires it.
- The demo must remain visually and functionally distinguishable from real playback.
- The user must be able to leave the connect flow safely.

## Flow 2: Listen to a track

```text
Now Playing
  ├── No active track → Empty cassette state
  └── Current track
      ├── Play → Provider command → Confirmed playing → Reels rotate
      ├── Pause → Provider command → Confirmed paused → Reels stop
      ├── Previous → Provider command → Track event → Label updates
      ├── Next → Provider command → Track event → Label updates
      └── Seek → Provider command → Confirmed progress
```

### Requirements
- The UI must reflect provider-confirmed state.
- Provider failures leave the last confirmed state visible.
- The user receives local, relevant feedback.

## Flow 3: Browse and play a playlist

```text
Library
  └── Playlists
      ├── Loading
      ├── Empty
      └── Playlist detail
          ├── View track list
          └── Play playlist → Provider → Now Playing
```

### Requirements
- Playlist order and track identity must come from the provider.
- Do not invent track counts, duration, or artwork.
- Do not make edit controls visible if playlist write permission is unavailable.

## Flow 4: Recover a disconnected session

```text
App detects invalid/revoked authorization
  └── Disconnected/reconnect state
      ├── Reconnect → Authorization → Connected
      └── Continue browsing local screens → Connect later
```

### Requirements
- Keep local preferences.
- Do not show stale connected status after authorization is invalid.
- Never log sensitive token data.

## Flow 5: Disconnect

```text
Settings
  └── Spotify connection
      └── Disconnect
          └── Confirmation
              ├── Cancel → Settings
              └── Confirm → Clear local credentials → Disconnected
```

### Requirements
- Explain the local effect of disconnecting.
- Do not imply that a Spotify subscription is cancelled.
- Clear refresh and access tokens from secure storage.
