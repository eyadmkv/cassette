# Cassette roadmap

**Checked against main:** 2026-12-29, commit `099e49f`.

The detail - phases, priorities and release gates - lives in [docs/roadmap.md](docs/roadmap.md). This page is the short answer: what is in the build you can download, what is deliberately off, and what is next.

## Now, in 0.11.0

- The transport row on the Windows taskbar thumbnail: play, pause, previous, next.
- Liked songs as a record on the left and its list on the right.
- A heart that saves the track that is playing, on a list row and on the deck.
- A square art window, so a cover shows whole instead of being cropped.
- The crate remembers the record you left and comes back to it.
- Lyrics with a source picker and word-by-word timing. An Arabic line keeps its spaces, and a line reads in the direction of its own words rather than its first character.
- The panel beside a song row stays open while you reach for the heart in it, and the heart on the deck is the same control as the heart on a row.
- The popup the taskbar thumbnail opens shows the tape instead of an empty shell.
- Scrollbars are drawn by the app, so no panel shows a raw Windows bar beside a themed one.
- Fixes: the tape counts the songs a collection really holds, the playlists rack scrolls, the mini player opens on the monitor you clicked from, small labels are readable, the retry after a sign-in waits for the rate limit instead of failing on it, Discord replies are read.

## Built, and off by choice

> "Your own music: a folder you choose, tags and artwork read properly, lyrics files beside a track, and everything playable offline - currently implemented but chosen to be off temporarily."

That is his wording, and it is accurate: the feature is in the tree and implemented. It is off for now because no track has been played from a local folder on a real Windows machine yet. While it is off, Settings shows no folder panel and the shelf shows no local tapes.

## Next

- One listening session on Windows with a Premium account. Everything below it waits on that.
- Turn local playback back on once a track has actually played.
- An assessment of a BitChord-style lyrics rendering - per-syllable, karaoke-shaped - against what the sources actually return. It is an assessment, not a promise: no source has yet been verified to give Arabic word timing.
- Make the word-gap measurement a gate. The shot runner prints the empty space between each pair of words in a timed line, but no gate fails on a zero yet.
- Fix the harness: it still draws local tapes with the feature off, so a local still is not evidence about the shipped build.
- Spotify's position on the developer policy is still unresolved and still a release blocker (P0 in [docs/roadmap.md](docs/roadmap.md)). That one is a decision, not a code change.

## Not planned

Downloading or decrypting audio from any streaming service.
