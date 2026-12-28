# Lyric source survey

No free candidate we verified adds Arabic-script word-level timing; the only source we found that explicitly claims both is paid and requires a server.  
The existing seven already cover LRC, TTML, QRC, LyricsPlus V2 and plain text.

Research snapshot: December 28, 2026. This is a public-document review, not a hit-rate test against the user's library. None of the sources publishes dependable Arabic coverage numbers. API access terms and rights to reproduce lyric content are separate from Cassette's MIT code license. No GPL- or AGPL-licensed provider code is proposed here; recheck any SDK or code dependency before importing it.

## Musixmatch

- **What it returns / Arabic evidence:** The official language reference includes Arabic. The Scale plan advertises line- and word-synchronized lyrics. However, public endpoint documentation is not enough to confirm the promised Arabic word timing: `track.richsync.get` describes fine-grained timing at character level, while the subtitle endpoint documents LRC/DFXP. No Arabic sample or library hit rate was verified.
- **License and use terms:** The API terms default to noncommercial use, require attribution and third-party permissions, and require written approval for commercial use. A paid API plan or App Store license certification is not by itself confirmation that Cassette's native desktop app can use it, or that all lyric rights are covered. The Scale plan indicates no caching.
- **Access model:** API credentials are secret and cannot be embedded in the distributed client. A backend/proxy must hold the key. The public pricing page mentions App Store license certification, but does not establish native desktop eligibility.
- **Limits and cost:** Scale advertises up to 2,000 lyric/sync calls per day and 20,000 total API calls per day. At the time checked, the page displayed a promotional price of $119.50/month. Treat both price and terms as needing a current vendor quote. Basic was displayed at $29.50/month and offered static lyrics only, so it does not meet the word-timing goal.
- **What must be true to ship:** Musixmatch must confirm in writing that Cassette's desktop app and intended use are licensed, confirm Arabic-script word-level output on the endpoint Cassette can use, provide the applicable price/quotas and rights scope, and approve the server-side key arrangement. Until then, this is a research lead, not a shippable source.
- **Sources:** [API pricing](https://about.musixmatch.com/api-pricing), [API terms](https://about.musixmatch.com/apiterms), [language reference](https://docs.musixmatch.com/enterprise-integration/api-reference/languages-get), [richsync endpoint](https://docs.musixmatch.com/lyrics-api/track/track-richsync-get), [subtitle endpoint](https://developer.musixmatch.com/documentation/api-reference/track-subtitle-get).

## Spicy Lyrics

- **What it returns / Arabic evidence:** The API returns its best available source, with community sync ahead of Apple Music. Its timing type can be syllable, line, or static. Its script guide says the main lyric layer should retain the performed writing system, but its public docs give no Arabic language guarantee or coverage figure. The API's syllable timing can be finer than word timing, but no Arabic result was verified.
- **License and use terms:** The terms allow displaying results in an app subject to their conditions, including attribution; they prohibit exporting results or exposing a public or third-party API, and limit in-app caching to 30 days. The terms do not grant the underlying song-lyric rights. The service is described as free, with no SLA, but access is not open sign-up.
- **Access model:** Applications require an invitation and review. The secret key must stay on a server. The documented client SDK is for Website/Library app types; the docs do not establish that a native desktop app such as Cassette may call it directly. A server-side proxy is the safe assumption unless Spicy confirms otherwise.
- **Limits and cost:** Limits are set per account in the dashboard; no public numeric quota was found. The service is described as free, but invite-only access and no SLA make availability uncertain. If a proxy is used, Cloudflare Workers lists a free allowance of 100,000 requests/day with a CPU limit; its paid plan starts at $5/month and includes monthly request/CPU allowances. That hosting figure excludes the lyric provider, deployment, and maintenance.
- **What must be true to ship:** Obtain an invite and written confirmation that the app type and server use are allowed; confirm attribution, caching, and lyric-rights terms; obtain a numeric quota; and test real Arabic-script tracks to establish useful coverage and timing. Do not treat its general script guidance as proof of Arabic catalog coverage.
- **Sources:** [API response](https://developers.spicylyrics.org/docs/reference/get.lyrics), [source order](https://developers.spicylyrics.org/docs/sync-sources), [keys and app approval](https://developers.spicylyrics.org/docs/keys), [client SDK scope](https://developers.spicylyrics.org/docs/sdk), [terms](https://developers.spicylyrics.org/terms), [language and script guide](https://guides.spicylyrics.org/s/transcription/doc/languages-scripts-romanization-5A2ng3QrHc), [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).

## lyricbook

- **What it returns / Arabic evidence:** Its API documents transcription with Arabic as a source language and word-level timing. It accepts audio for transcription jobs; it is not a ready-made searchable lyric catalog. No Cassette-library coverage test was run.
- **License and use terms:** Its terms describe sheets for personal listening, study, or accessibility and prohibit publishing lyrics without rights-holder permission. This is not a general-purpose grant to redistribute displayed lyrics in a client app.
- **Access model:** A secret API key and server-side calls are required. A job can include up to 50 songs, with each song up to 30 minutes.
- **Limits and cost:** No fixed numeric API rate limit was found in the public docs. The service charges one credit per audio minute, rounded up. Public retail rates were roughly $0.05-$0.08 per minute, with lower negotiated pricing for larger packages. Actual transcription volume would drive recurring costs.
- **What must be true to ship:** The vendor would need to grant rights for Cassette's distribution and use case, and the app would need a server and budget for audio submission and per-minute transcription. Without those, this is not a viable general lyric source.
- **Sources:** [API docs](https://lyricbook.ai/docs/api), [terms](https://lyricbook.ai/terms), [pricing](https://lyricbook.ai/pricing), [FAQ](https://lyricbook.ai/faq), [enterprise pricing](https://lyricbook.ai/enterprise).

## Megalobiz

- **What it returns / Arabic evidence:** The developer API returns synchronized LRC lines, not word-level timing. Public pages include Arabic-script examples, but the example checked was unpaired, so it does not establish usable Arabic coverage. No official Arabic hit-rate claim was found.
- **License and use terms:** The developer page asks for a backlink and prohibits mirroring or bulk downloading. The terms describe personal, noncommercial use. They do not clearly establish that a distributed third-party desktop app may call and display the API, so app eligibility needs explicit confirmation. This API's terms are not an open-source license for lyrics.
- **Access model:** A key is optional in the public docs; an anonymous caller can make requests, while a free API key raises the quota. The public pages do not establish that using the anonymous endpoint from a distributed client is permitted by the terms.
- **Limits and cost:** Anonymous access is limited to 30 requests/minute and 1,000/day per IP. A free key is listed at 300/minute and 20,000/day. No fee is listed for the key, but the documented use limits and noncommercial terms remain.
- **What must be true to ship:** Get confirmation that the terms cover a distributed client app, including its use pattern and attribution, and prove meaningful Arabic-script match yield. Even if cleared, line-only timing makes it a lower-value addition than a source with Arabic word timing.
- **Sources:** [developer API](https://megalobiz.com/developers), [terms](https://megalobiz.com/about/terms-and-conditions), [Arabic-script example](https://megalobiz.com/lrc/237611/unravel-arabic-version).

## LyricFind through Tuned Global

- **What it returns / Arabic evidence:** The documented integration can return line-timed LRC where available. Public documentation did not establish Arabic catalog coverage or word-level timing.
- **License and use terms:** Access requires an integrated third-party license and country-specific rights clearance. This is a commercial licensing path, not a permissive data license; the precise rights must be negotiated for the app and territories.
- **Access model:** The integration requires API credentials. Public docs do not say whether a key may be embedded in a native client, so plan on server-side access unless the vendor explicitly approves client use.
- **Limits and cost:** Public pricing and numeric rate limits were not found. They must be obtained from the vendor or integration partner.
- **What must be true to ship:** Secure a written integration and rights agreement for Cassette's desktop distribution, obtain price, quota, Arabic-coverage, and credential-placement terms, and validate that line LRC adds enough value over the existing providers. Given the current evidence, it is a poor first choice for an Arabic word-timing gap.
- **Sources:** [lyrics endpoint](https://docs.tunedglobal.com/api-docs/tracks-songs-and-voice/songs/content/get-song-lyrics), [lyrics by ISRC](https://docs.tunedglobal.com/api-docs/tracks-songs-and-voice/songs/content/get-lyrics-by-isrc).

## KuGou, omitted from the candidate list

The provider code explicitly omits KuGou because a verified HTTPS search did not return a matchable candidate. This survey did not find a source-grounded reason to add it back, and did not establish its current licensing, rate limits, Arabic-script coverage, or desktop-app terms. Reconsider only after a verified search path returns candidates that Cassette can match safely, followed by a terms and rights review.

## Existing Cassette baseline

Reviewed at commit [`3fb79f699f990f88a0b02ce5efebfb8872a3a440`](https://github.com/eyadmkv/cassette/tree/3fb79f699f990f88a0b02ce5efebfb8872a3a440). The implementation order in `src/lib/lyrics/provider.ts` is LRCLIB, lrc.red, BiniLyrics, LyricsPlus, Unison, BetterLyrics, and BetterLyrics Portato. It explicitly leaves KuGou out for lack of a matchable verified HTTPS result.

| Provider | Format handled in the current implementation |
| --- | --- |
| LRCLIB | Synced LRC; can fall back to plain text, including stripped timestamps when a synced record fails the duration check. |
| lrc.red | LRC. |
| BiniLyrics | LRC or TTML, depending on the returned lyrics file. |
| LyricsPlus | LyricsPlus V2 timed entries, including per-entry syllable timing. |
| Unison | Uses the response's declared format, defaulting to plain text if absent. |
| BetterLyrics | TTML. |
| BetterLyrics Portato | QRC. |

`parseLyrics` handles LRC, TTML, QRC, LyricsPlus V2, and plain text. The timed formats can carry fine-grained timing in their own shapes: LRC word markers, TTML timed spans, QRC timed segments, and LyricsPlus V2 syllables. This is existing timing capability, not evidence of Arabic hit rate. The provider code does not document per-language coverage or measured provider hit rates.

The native `src-tauri/src/lyrics.rs` code queries these sources over HTTPS, validates returned track identity from response metadata, and rejects mismatched or insufficiently grounded results. The TypeScript provider layer applies a 15-second overall search budget; LRCLIB has a six-second request timeout and the other providers use three seconds. These safeguards are relevant if a new source is considered, but do not grant rights to its content.

**Recommendation:** Keep this roadmap item blocked on licensing, access, and operating cost, not engineering. Validate Musixmatch first only if it confirms desktop-app rights and returns Arabic-script word timing through an approved server-side integration at an acceptable price. If that fails, Spicy is the best lower-cost research test, but only after invite approval and an Arabic coverage test. No provider is added by this survey.

**Repository sources:** [`provider.ts`](https://raw.githubusercontent.com/eyadmkv/cassette/3fb79f699f990f88a0b02ce5efebfb8872a3a440/src/lib/lyrics/provider.ts), [`lyrics.rs`](https://raw.githubusercontent.com/eyadmkv/cassette/3fb79f699f990f88a0b02ce5efebfb8872a3a440/src-tauri/src/lyrics.rs).
