# Spotify integration

How Cassette talks to Spotify, and what Spotify's rules say about it. Everything here was checked on 26 December 2026. Spotify changes both its documentation and its access rules, so read the linked pages again before a release.

## Access tiers

Spotify moved to three tiers in December 2026:

- **Personal** for hobby projects, learning and personal, non-commercial use. Spotify's announcement says an app can serve up to 5 users; the access-tier documentation puts it as the owner plus up to five other people you add in User Management. The owner needs Premium.
- **Business** for companies building public integrations. A registered business, Know Your Business verification, and Spotify's approval. The old 250,000 monthly user requirement is gone.
- **Partner** for large companies working directly with Spotify.

Apps that were in Development Mode are now Personal, and new apps start there. Check the tier on your app's overview before you use Cassette with anyone else, because a Personal app answers `403` for a user who is not on its allowlist, and it does so after they have already signed in.

Sources:
- https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers
- https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers
- https://developer.spotify.com/personal/documentation/web-api/concepts/user-management

## The Client ID

Cassette ships no app registration. You create the app and paste in its Client ID, which is public configuration and not a credential. Cassette never asks for a Client Secret and has nowhere to put one.

The app you create needs one redirect URI registered:

```text
http://127.0.0.1:8899/callback
```

The listener binds to loopback and the path stays `/callback`. Register exactly what the app shows you.

If 8899 is taken, the listener falls back to a free port and the app sends Spotify there. Spotify accepts any port on a loopback address for a PKCE request as long as the path matches a registered loopback URI, so the sign-in works without a second registration.

## Signing in

Authorization Code with PKCE, and nothing else:

- Every attempt makes its own verifier, its own state value and its own redirect.
- The browser does the signing in, on Spotify's site. Cassette never sees a password.
- Rust listens on the loopback port and reads the callback line.
- The state is checked before the code is exchanged, so a reply that belongs to another attempt is refused rather than reported as a failure.
- The listener gives up after five minutes if the browser never comes back.

References:
- https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow
- https://developer.spotify.com/documentation/web-api/concepts/redirect_uri

## Tokens

- The access token lives in memory and nowhere else.
- The refresh token is encrypted with Windows DPAPI and written to the application configuration directory.
- Non-Windows development builds fall back to a plain file. They are not release targets.
- Concurrent callers share one refresh, so a burst of requests cannot start five of them.
- A refresh token Spotify no longer accepts clears the local session and asks for a sign-in.
- Disconnect unregisters the player and deletes the stored refresh token.

Deleting the local copy does not revoke the app at Spotify. You can also remove it from the connected apps in your Spotify account.

## Playback

Cassette is a Spotify Connect device of its own, through the Web Playback SDK.

Authorization, SDK start, device readiness and playback state are separate steps, and a successful sign-in does not mean the player is ready. Commands carry the device ID the SDK handed back. When Spotify says there is no active device, Cassette transfers playback to its own device and retries once, rather than sending the command to whatever else happens to be playing.

SDK events update the snapshot the interface draws from. A local timer moves progress between events, and a slower poll notices when playback has moved to another device.

The SDK is browser JavaScript. WebView2 is Chromium, so it can run it, but that is not the same as hearing audio: the packaged app still needs a real playback test.

Reference: https://developer.spotify.com/documentation/web-playback-sdk

## Premium

Spotify only streams through the platform to Premium accounts, and the Web Playback SDK is no exception. A free account can sign in and browse; it cannot play.

Reference: https://developer.spotify.com/policy

## What the API allows

The February 2026 changelog cut the search limit from 50 to 10, so Cassette asks for ten at a time and pages with offsets. The December 2026 changelog introduced the tiers, added an optional `best_match` field to search, corrected the playlist-item access rules, and restored several endpoints and fields to the Personal tier. An endpoint existing in an older example proves nothing about today.

References:
- https://developer.spotify.com/documentation/web-api/references/changes/february-2026
- https://developer.spotify.com/documentation/web-api/references/changes/december-2026
- https://developer.spotify.com/documentation/web-api/reference/search

## The Developer Policy

Spotify published an updated Developer Policy effective **7 January 2027**. Existing developers have to comply by then; new ones from sign-up. Two restrictions sit directly on this design.

**Section III.6, synchronising with visual media.** The policy forbids synchronising sound recordings with visual media: video, slideshows and similar. Cassette animates reels and repaints a label while music plays. Whether an interactive player interface counts as visual media is the question I cannot answer from the policy text, and it needs Spotify's answer rather than mine.

**Section III.11, replacing a core Spotify experience.** The policy restricts anything that mimics, replicates or replaces a core Spotify experience without prior written permission, and asks for independent value. A standalone Spotify client is close to that line by construction.

Two more things worth knowing before you hand a build to anyone: the Web Playback SDK documentation says the SDK must not be used in commercial projects without Spotify's prior written approval, and the policy also asks developers to publish a privacy policy covering what they collect and share. Open source does not by itself make the integration compliant.

If you plan to distribute Cassette, get an answer from Spotify first, and write the privacy policy before other people install it.

References:
- https://developer.spotify.com/policy
- https://developer.spotify.com/terms
- https://developer.spotify.com/documentation/web-playback-sdk

## What has actually been verified

Automated tests cover the local side: state handling, token refresh, request handling, response mapping, sorting, pagination arithmetic, and the Rust callback parser.

The Windows workflow builds the real installer and asks WebView2 whether it can reach a supported key system. It found Widevine available for both plain and secure decryption, and PlayReady absent. That tells you the shell can reach a key system. It says nothing about whether Spotify streams.

None of this establishes that:
- OAuth completes in the packaged app against a real Spotify app.
- Spotify registers the device in a real session.
- Audio comes out of the speakers.
- Spotify has approved the product under the updated policy.

Those need a person, a Premium account, and an answer from Spotify.
