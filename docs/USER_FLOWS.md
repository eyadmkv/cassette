# User flows

## First launch

1. Cassette opens on the setup screen, because there is no Client ID yet.
2. You create a Spotify developer app and register `http://127.0.0.1:8899/callback`.
3. You paste the Client ID in and save it.
4. The main application opens.
5. In Settings you press **Connect Spotify**.
6. Your browser opens Spotify's authorization page.
7. You approve, and Spotify sends you back.
8. Cassette checks the reply, exchanges the code, and starts its player.

If you cancel at Spotify or something fails, Settings lets you start again.

## Listening

1. You open Now Playing.
2. The current track appears as soon as Spotify gives one.
3. You press play, pause, previous, next, shuffle, repeat, or move the seek and volume sliders.
4. Cassette sends that to its own Connect device.
5. The provider reports what actually happened.
6. The label, progress, controls and reels follow that report.

If another device is playing, Cassette says which one and offers **Play here instead**, so you decide where the music comes out. Separately, when a command comes back saying no device is active, Cassette moves playback onto its own device and sends it once more, because that command had nowhere to go.

## Search

1. You open Search and type.
2. Cassette asks Spotify for the result types you selected.
3. You narrow it to tracks, artists, albums or playlists.
4. You change the sort order, or load more results.
5. Picking a result opens its page or starts playback.

An empty answer says there is nothing. A rate limit and a network failure each say what they are, because they need different things from you.

## The library

1. You open Library.
2. Cassette loads the collection, and more as you go down.
3. You pull a tape and read its J-card.
4. You send it to the deck, or open its page.

Liked songs are a list with a **Load more** button.

## Explore

1. You open Explore.
2. Cassette loads what you played recently and your top tracks.
3. You play one, or add it to the queue.

If Spotify has not granted a permission, the list says which, and takes you to Settings.

## Disconnecting

1. In Settings you press **Disconnect**.
2. Cassette tells you the local session will be removed, and asks.
3. You confirm.
4. Cassette unregisters the player and deletes the stored refresh token.
5. The app goes back to its disconnected state.

Disconnecting does not cancel your subscription, and it does not revoke the app at Spotify. To do that, remove Cassette from the connected apps in your Spotify account.

## Forgetting the setup

1. In Settings you choose to forget the Client ID and session.
2. Cassette asks first.
3. It clears the Client ID and the stored tokens.
4. The setup screen comes back.
