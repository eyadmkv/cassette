# Cassette roadmap

**Checked against main:** 2026-12-29, commit `e060bd1`, shipped as 0.13.4.

The detail - phases, priorities and release gates - lives in [docs/roadmap.md](docs/roadmap.md). This page is the short answer: what is in the build you can download, what is deliberately off, and what is next.

What the screenshot gates protect: each gated screen is one where a still can look right and be wrong - a tab whose label disappeared into its own pill, a crate that forgot where you were, a sleeve that letterboxed its art - so every gate drives the real interaction or asserts a relationship (ink against its surface, a box's shape against its rule, a key against a hand) rather than pinning pixels.

## Now, in 0.13.4

- The tape behaves like a tape: the pack on each hub follows the length actually wound there, the hubs turn at the speed the tape runs, and Next and Back wind there instead of cutting.
- A dark room: Settings has an Appearance panel with follow the machine, light, or dark, applied before the first paint in both windows.
- A square art window, and print fills it. A cover fills a square box rather than sitting inside it with paper above and below, which is what a cassette does; the one box that is not square, the spine, fits the whole cover inside instead. **This reverses what this page promised until 0.13.4.** The old line said a square window means a cover shows whole instead of being cropped. That was true of every Spotify cover, because those are square, and it stopped being the right rule for a file on your own computer whose embedded art is not square: that art now fills the window and is cut at the edges rather than letterboxed.
- The crate remembers the record you left and comes back to it, and re-filing the crate starts at the top of the new arrangement, because a new filing is a new arrangement rather than the same one rearranged underneath you.
- Lyrics with a source picker and word-by-word timing. An Arabic line keeps its spaces, and a line reads in the direction of its own words rather than its first character. A line that is a stage direction - one bracketed word on its own - is dropped rather than sung.
- A sheet with line timing but no word timing says so, instead of looking like a stuck emphasis.
- The transport row on the Windows taskbar thumbnail: play, pause, previous, next.
- Liked songs as a record on the left and its list on the right.
- A heart that saves the track that is playing, on a list row and on the deck.
- The panel beside a song row stays open while you reach for the heart in it, and the heart on the deck is the same control as the heart on a row.
- The popup the taskbar thumbnail opens shows the tape instead of an empty shell.
- Scrollbars are drawn by the app, so no panel shows a raw Windows bar beside a themed one.
- Fixes: the tape counts the songs a collection really holds, the playlists rack scrolls, the mini player opens on the monitor you clicked from, small labels are readable, the retry after a sign-in waits for the rate limit instead of failing on it, Discord replies are read.

## Built, and off by choice

> "Your own music: a folder you choose, tags and artwork read properly, lyrics files beside a track, and everything playable offline - currently implemented but chosen to be off temporarily."

That is his wording, and it is accurate: the feature is in the tree and implemented. It is off for now because no track has been played from a local folder on a real Windows machine yet. While it is off, Settings shows no folder panel and the shelf shows no local tapes.

## Next

- One listening session on Windows with a Premium account, on a build installed from a release rather than run from source. Everything below it waits on that.
- Turn local playback back on once a track has actually played.
- Fix the harness: it still draws local tapes with the feature off, so a local still is not evidence about the shipped build.
- An assessment of a BitChord-style lyrics rendering - per-syllable, karaoke-shaped - against what the sources actually return. It is an assessment, not a promise: no source has yet been verified to give Arabic word timing.
- Code signing, so Windows stops warning people about an installer that is not signed.
- Spotify's position on the developer policy is still unresolved and still a release blocker (P0 in [docs/roadmap.md](docs/roadmap.md)). That one is a decision, not a code change.

## Not planned

Downloading or decrypting audio from any streaming service.
