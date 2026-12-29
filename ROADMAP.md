# Cassette roadmap

**Checked against main:** 2026-12-29, commit `099e49f`.

The detail - phases, priorities and release gates - lives in [docs/roadmap.md](docs/roadmap.md). This page is the short answer: what is in the build you can download, what is deliberately off, and what is next.

## Now, in 0.11.0

- The transport row on the Windows taskbar thumbnail: play, pause, previous, next.
- Liked songs as a record on the left and its list on the right.
- A heart that saves the track that is playing, on a list row and on the deck.
- A square art window, so a cover shows whole instead of being cropped.
- The crate remembers the record you left and comes back to it.
- Lyrics with a source picker and word-by-word timing, including Arabic lines that keep their spaces.
- Fixes: the tape counts the songs a collection really holds, the playlists rack scrolls, the mini player opens on the monitor you clicked from, small labels are readable, the retry after a sign-in waits for the rate limit instead of failing on it, Discord replies are read.

## Off in this build

- **Local files.** The code is in the repo, behind one flag, and switched off. It needs one real track played out of a speaker on Windows before it ships, so Settings has no folder panel and the shelf shows no local tapes.

## Next

- One listening session on Windows with a Premium account. Everything below it waits on that.
- Turn local playback back on once a track has actually played.
- An assessment of a BitChord-style lyrics rendering - per-syllable, karaoke-shaped - against what the sources actually return. It is an assessment, not a promise: no source has yet been verified to give Arabic word timing.
- Make the word-gap measurement a gate. The shot runner prints the empty space between each pair of words in a timed line, but no gate fails on a zero yet.
- Fix the harness: it still draws local tapes with the feature off, so a local still is not evidence about the shipped build.
- Spotify's position on the developer policy is still unresolved and still a release blocker (P0 in [docs/roadmap.md](docs/roadmap.md)). That one is a decision, not a code change.

## Not planned

Downloading or decrypting audio from any streaming service.
