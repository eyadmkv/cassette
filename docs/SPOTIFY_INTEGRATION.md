# Spotify Integration

How Cassette talks to Spotify, what it asks for, what Spotify currently permits,
and what has actually been verified. Everything here was checked against Spotify's
own documentation on 2026-12-26 unless it says otherwise.

## 1. Model: you bring your own Client ID

Cassette ships no Spotify application. Each user creates their own app in the
Spotify developer dashboard and pastes its **Client ID** into Cassette. This is
structural, not a preference:

- No Client ID is compiled into the app, committed to the repository, or bundled
  in an installer.
- No Client Secret exists anywhere in the product. Cassette never asks for one.
- The Client ID is public information and is stored in the app's local settings,
  not in credential storage. It is not a token and grants nothing on its own.

The trade-off is a first-run step. `src/Setup.tsx` walks through it in the app and
`README.md` walks through it in writing, because a user who has never created a
Spotify app should not need to read source code.

## 2. Redirect URI

```
http://127.0.0.1:8899/callback
```

That exact string goes in the dashboard's **Redirect URIs** field. It is
`127.0.0.1`, not `localhost`, because Spotify does not accept `localhost` for a
loopback redirect.

Spotify accepts **any port** on a loopback address in a PKCE request as long as
the path matches the registered URI. Cassette therefore binds 8899 and falls back
to a free port if it is taken; only `/callback` has to match. This is why a busy
port is not a sign-in failure.

A custom scheme (`cassette://callback`) is also permitted for desktop apps, but it
needs OS-level scheme registration and behaves less predictably on Windows, so
loopback is what this app uses.

## 3. Authorisation

Authorization Code with **PKCE**, no secret:

- A fresh 64-character verifier and a random `state` per attempt.
- `state` is validated before the code is exchanged; a mismatch is rejected, not
  reported as a failure.
- The browser is opened by the native layer, which will only open Spotify's
  authorise and dashboard pages.
- The loopback listener answers with a small page telling the user to return to
  the app, and gives up after five minutes.

Scopes, each one tied to a feature that exists:

| Scope | Used for |
|---|---|
| `streaming` | Web Playback SDK audio |
| `user-read-playback-state` | what is playing, and the device list |
| `user-modify-playback-state` | play, pause, skip, seek, volume, queue |
| `user-read-recently-played` | Explore |
| `user-top-read` | Explore |
| `user-library-read` | saved albums and liked songs |
| `user-follow-read` | followed artists |
| `playlist-read-private` | private playlists |
| `playlist-read-collaborative` | collaborative playlists |

`user-read-email` and `user-read-private` were requested by the previous version
and never read; they are gone.

## 4. Tokens

- The **access token** lives in memory only.
- The **refresh token** is sealed with Windows DPAPI and written to the app config
  directory, so the ciphertext is bound to the Windows account that created it.
  On other platforms the value is stored unencrypted, which is documented rather
  than disguised: only Windows is a supported target.
- Refresh happens before expiry, once, shared by every caller. The SDK's
  `getOAuthToken` callback asks the same token source, so the player cannot be
  handed a stale token.
- `invalid_grant` clears the stored session and asks for a new sign-in. A network
  failure is reported as offline and keeps the stored session.
- **Disconnect** unregisters the player, forgets the in-memory token and deletes
  the stored refresh token. Spotify has no revocation endpoint for public clients,
  so the way to remove Cassette's access entirely is the "Apps with access" list in
  the user's Spotify account; the app says so.

## 5. Playback device

Cassette is a Spotify Connect device through the Web Playback SDK.

- Authorisation, SDK initialisation, device readiness and playback are four
  separate states. The interface shows which one it is in.
- Every command carries Cassette's `device_id`. Nothing is sent to "whatever
  device is active".
- If Spotify answers that there is no active device, playback is transferred to
  Cassette (`PUT /me/player` with `device_ids`, `play: false`) and the command is
  retried once. Transferring does not start playback by surprise.
- State comes from the SDK's `player_state_changed` event. A one-second local tick
  keeps the counter and the reels smooth between events; a fifteen-second poll
  exists only to notice another device taking over.
- `not_ready` and player errors are surfaced as messages, and the player is never
  reported as playing when it is not.

## 6. Premium

Spotify requires Premium for the Web Playback SDK, and its current documentation
also requires Premium on the account that owns the developer app. Both are stated
in the setup screen, next to the Client ID field, and in Settings. On a Free
account Cassette connects and then refuses to stream.

## 7. Current API constraints

From Spotify's February 2026 platform update, which is in force:

- `GET /search` caps `limit` at **10** (default 5). Cassette pages by `offset`.
- Removed: `GET /artists/{id}/top-tracks`, `GET /browse/new-releases`,
  `GET /albums` (several), `GET /artists` (several), `PUT /me/following`,
  `PUT|DELETE /me/tracks`, and the `/playlists/{id}/tracks` family.
- Added: `GET /playlists/{id}/items`, which is what Cassette reads.
- Still available: all player endpoints including transfer, `/me/tracks` (read),
  `/me/albums`, `/me/following` (read), `/artists/{id}/albums`, `/albums/{id}`.

An artist page is therefore built from the artist's albums, not from top tracks,
because top tracks no longer exist as an endpoint.

## 8. Policy questions that are not resolved here

Cassette's premise runs into two clauses of the Spotify Developer Policy. The text
below is quoted from <https://developer.spotify.com/policy> as retrieved on
2026-12-26; that version is dated "Effective as of 7 January, 2027". This is not
legal advice, and neither question can be settled by an engineer reading the text.

**Clause III.6**

> Do not synchronize any sound recordings with any visual media, including any
> advertising, film, television program, slideshow, video, or similar content.

Cassette's reels turn while music plays and its label changes with the track. A
reasonable person could read that as an interface reflecting playback state, or as
exactly the synchronisation the clause forbids. The clause does not say which.

**Clause III.11**

> Do not build products or services that mimic, or replicate or attempt to replace
> a core user experience of Spotify or its group companies without our prior
> written permission.

Cassette's stated purpose is that the user never needs to open the official
Spotify client. That is a description of replacing a core experience. Clause
III.11 also requires that the product "add independent value", which the cassette
interface is meant to do, but the exception is Spotify's to grant, not ours to
claim.

Two further facts that belong with the above:

- The SDK's own documentation says it "must not be used in commercial projects
  without Spotify's prior written approval". MIT-licensed free distribution is not
  commercial in the ordinary sense, but that is a reading, not an answer.
- Clause III.6 and III.11 are both "written permission" clauses. Until Spotify
  answers, a published release would be claiming a compliance nobody has confirmed.

Consequence for this repository: the engineering is complete, the release workflow
builds the installers, and a tag produces a **draft** release. Publishing is a human
decision that depends on the answers above.

## 9. What has been verified, and what has not

Verified in this repository, by automated checks:

- PKCE request construction, state validation, callback error handling.
- Token refresh, single-flight behaviour, expiry margins, `invalid_grant` handling.
- API retry behaviour on 401, 429 and 403, and the error kinds the interface shows.
- Payload normalisation, including missing metadata.
- Local sorting and paging arithmetic.
- The Rust callback parser and the `open_external` allowlist.
- The packaged app launches on a Windows runner and reports whether it can reach a
  Widevine or PlayReady key system.

Known gaps in the implementation, stated rather than hidden:

- Search pages by `offset` and does not deduplicate, so a shifting result order can
  repeat a row. It cannot drop one.
- Playback commands are not serialised. Two commands in the same tick can both
  decide a transfer is needed; the second is a no-op on the same device, but
  nothing prevents it.

Not verified, and not claimed:

- That audio actually plays. This needs a Spotify Premium account signed in through
  the SDK on a Windows machine.
- That the packaged app completes a real OAuth round trip end to end.
- Anything about Windows media keys, tray behaviour or install/uninstall behaviour
  beyond the installer being produced.

## 10. References

- Redirect URIs: <https://developer.spotify.com/documentation/web-api/concepts/redirect_uri>
- Authorization Code with PKCE: <https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow>
- Apps and the dashboard: <https://developer.spotify.com/documentation/web-api/concepts/apps>
- Web Playback SDK: <https://developer.spotify.com/documentation/web-playback-sdk>
- February 2026 API changelog: <https://developer.spotify.com/documentation/web-api/references/changes/february-2026>
- Developer access update: <https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security>
- Developer Policy: <https://developer.spotify.com/policy>
