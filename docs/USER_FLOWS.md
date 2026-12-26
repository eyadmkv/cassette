# User Flows

## First launch

1. Cassette opens the setup screen because no Client ID is saved.
2. The user creates a Spotify developer app and registers the redirect URI.
3. The user pastes the Client ID and saves it.
4. Cassette opens the main application.
5. The user opens Settings and selects Connect Spotify.
6. The browser opens the Spotify authorization page.
7. The user approves access and returns to Cassette.
8. Cassette validates the callback, exchanges the code, and initializes its player.

If authorization is cancelled or fails, the user can try again from Settings.

## Listening

1. The user opens Now Playing.
2. Cassette displays the current track when Spotify provides one.
3. The user selects Play, Pause, Previous, Next, Shuffle, Repeat, Seek, or Volume.
4. Cassette sends the action to its own Spotify Connect device.
5. The provider reports the resulting state.
6. The track label, progress, controls, and reel animation update.

If another Spotify device is active, Cassette identifies it and offers to move playback to the Cassette device.

## Search

1. The user opens Search and enters a query.
2. Cassette requests the selected result types from Spotify.
3. The user filters by track, artist, album, or playlist.
4. The user changes sort order or moves to another result page.
5. Selecting a result opens its detail page or starts a supported playback action.

An empty response shows a no-results message. Rate limits and network errors are shown separately.

## Browse the library

1. The user opens Explore or Library.
2. Cassette loads the available collections.
3. The user opens an album, artist, or playlist.
4. Cassette displays the returned metadata and item list.
5. The user starts playback or queues a supported item.

## Disconnect

1. The user opens Settings and selects Disconnect.
2. Cassette explains that the local Spotify session will be removed.
3. The user confirms.
4. Cassette unregisters the player and deletes the stored refresh token.
5. The app returns to the disconnected state.

Disconnecting Cassette does not cancel a Spotify Premium subscription. To revoke access from the Spotify account, the user can also remove Cassette's app authorization from their Spotify account settings.

## Reset local setup

1. The user opens Settings and chooses Forget this Client ID and session.
2. Cassette asks for confirmation.
3. After confirmation, Cassette clears the Client ID and local tokens.
4. The setup screen appears on the next render.
