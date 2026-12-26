# Spotify Integration

This document describes Cassette's Spotify integration and the platform requirements checked on December 26, 2026. Spotify's documentation and access rules can change; review the linked pages before each release.

## Developer access

Spotify announced three developer tiers in December 2026:

- **Personal:** for hobby projects, learning, and personal, non-commercial use. Spotify says Personal-tier apps can serve up to five users.
- **Business:** for registered businesses building public integrations. Applicants need business verification and approval.
- **Partner:** for integrations developed directly with Spotify.

Apps previously in Development Mode moved to the Personal tier. New apps start on Personal. Check the tier shown in the developer dashboard before using Cassette with other people.

Source: https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers

## Client ID

Cassette does not ship a Spotify app registration. Each user creates an app in the Spotify developer dashboard and enters its Client ID in Cassette.

The Client ID is public configuration. Cassette does not ask for or use the Client Secret.

The setup instructions ask the user to enable the Web API and register this redirect URI:

~~~text
http://127.0.0.1:8899/callback
~~~

The callback listener binds to the loopback interface. The path must remain /callback. Use the exact URI shown in the app when registering the redirect.

## Authorization

Cassette uses Authorization Code with PKCE.

- Each sign-in attempt creates a verifier and state value.
- The browser opens Spotify's authorization page.
- The Rust layer listens for the loopback callback.
- The callback path and request format are checked by the native listener.
- The returned state is checked before the authorization code is exchanged.
- The listener times out if the browser does not return.

Cassette does not collect Spotify passwords. Authentication takes place on Spotify's site.

References:
- https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow
- https://developer.spotify.com/documentation/web-api/concepts/redirect_uri

## Token storage

- The access token stays in memory.
- The refresh token is protected with Windows DPAPI and stored in the application configuration directory.
- On non-Windows development builds, the fallback storage is a plain file. Those builds are not release targets.
- Token refresh is shared so concurrent requests do not start separate refresh operations.
- An invalid refresh token clears the local session and requires another sign-in.
- Disconnect unregisters the player and removes the locally stored refresh token.

Deleting the local token does not revoke the app from the user's Spotify account. The user can also remove the app from the account's connected-app settings.

## Playback

Cassette uses the Spotify Web Playback SDK to register as a Spotify Connect device.

The app separates authorization, SDK initialization, device readiness, and playback state. A successful OAuth response does not mean the player is ready.

Playback commands target the device ID returned by Cassette's SDK player. If Spotify reports that no active device is available, Cassette transfers playback to its own device and retries the command once.

The SDK's playback-state event updates the provider snapshot. The interface uses that snapshot for the current track and reel animation.

The Web Playback SDK is a browser-side JavaScript library. It supports Microsoft Edge and other major browsers, but the packaged WebView2 runtime still needs a real playback test.

Reference: https://developer.spotify.com/documentation/web-playback-sdk

## Premium requirement

Spotify restricts streaming of music through the Spotify Platform to Premium subscribers. The Web Playback SDK requires a Premium account for playback.

Reference: https://developer.spotify.com/policy

## API behavior

Spotify's February 2026 Web API changelog reduced the maximum search limit from 50 to 10. Cassette requests ten results at a time and uses offsets for pagination.

The December 2026 changelog introduced the Personal and Business tiers, added the optional search best_match field, corrected playlist-item access rules, and restored several endpoints and response fields to the Personal tier. Do not rely on an endpoint being available solely because it appeared in older examples.

References:
- https://developer.spotify.com/documentation/web-api/references/changes/february-2026
- https://developer.spotify.com/documentation/web-api/references/changes/december-2026
- https://developer.spotify.com/documentation/web-api/reference/search

## Developer Policy review

Spotify published an updated Developer Policy with an effective date of January 7, 2027. Spotify's December 8 announcement says existing developers must comply by that date; new developers must comply from sign-up.

Two restrictions need a response before Cassette is distributed:

**Visual synchronization**

Section III.6 prohibits synchronizing sound recordings with visual media, including video, slideshows, and similar content. Cassette animates the reels while music plays and updates the label when the track changes. The scope of this restriction for an interactive music-player interface needs clarification from Spotify.

**Replacing a core Spotify experience**

Section III.11 restricts products that mimic, replicate, or attempt to replace a core Spotify experience without prior written permission. Cassette is a standalone Spotify player, so this restriction is directly relevant. The policy also requires independent value or functionality.

The Web Playback SDK documentation separately states that the SDK must not be used in commercial projects without Spotify's prior written approval. Spotify's policy also restricts commercial use of streaming applications.

Cassette is open source, but that alone does not establish that the integration complies with Spotify's terms. Obtain clarification or permission where required before publishing a Spotify-connected release.

The updated policy also requires developers to provide users with a privacy policy that explains how user data is collected, used, and shared. Add a public privacy policy before distributing the application to other users.

References:
- https://developer.spotify.com/policy
- https://developer.spotify.com/terms
- https://developer.spotify.com/documentation/web-playback-sdk
- https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers

## Verification status

Automated checks cover the local implementation of authorization state handling, token refresh, API request handling, response normalization, sorting, and pagination arithmetic. Rust tests cover the callback parser and native helper behavior.

The Windows workflow builds the packaged application and checks whether WebView2 can access a supported encrypted-media key system.

These checks do not establish that:
- OAuth completes in the packaged app against a real Spotify developer app.
- Spotify registers the device in a real user session.
- Audio plays through the packaged application.
- The product has Spotify's approval under the updated Developer Policy.

Those items require manual testing or a response from Spotify.
