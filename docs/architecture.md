# Architecture

Tauri 2 owns the native application window, Windows packaging, and future operating-system integrations. React and TypeScript own the interface and presentation state.

Keep Spotify integration behind a provider boundary. Components should consume connection state, current-track metadata, playback state, and supported controls without calling Spotify endpoints directly.

Credentials and refresh tokens must never be stored in source files, local storage, or committed environment files. Use secure desktop-side storage when an approved OAuth model is selected.

The current track list and controls are local demo state. No audio is streamed, and no Spotify account is contacted.
