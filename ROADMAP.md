# Cassette

**Last checked against current main code:** 2026-12-28, commit `7b490bfced5cf58cd41f259cec484f31f598de19`.

## Working on currently

- [ ] The line being sung written on the tape's label, and clicking it opening the full lyrics. **Partly implemented:** the timed line appears on the tape label, but the label itself is not clickable; the Lyrics button opens the sheet.

## Small

No small items remain open at the checked commit.

## Medium

- [ ] Choose which source the lyrics come from
- [ ] Artists as a crate behind the A to Z rail, with their records inside. **Partly implemented:** `src/lib/crate.ts` can group saved albums and build an A-to-Z index, and saved albums retain artist IDs. The Artists tab still shows a paged grid of followed artists; no crate UI uses that data. The rail now has a `#` bucket in front of A for names that open with a digit or a symbol.
- [ ] A way back out of an album or artist page. **Partly implemented:** Back works after normal in-app navigation and appears in loading/error/unavailable states, but a detail route restored on launch has no history entry, so its Back button is disabled.
- [ ] Media keys and keyboard shortcuts. **Partly implemented:** Space toggles playback and Ctrl+Left/Right selects the previous/next track. The app publishes system media metadata and playback state, but does not register media-key action handlers.
- [ ] A tray player
- [ ] A Walkman-shaped mini player
- [ ] Controls on the Windows taskbar thumbnail
- [ ] Uses less memory while minimised

## Big

- [ ] Your own music: a folder you choose, tags and artwork read properly, lyrics files beside a track, and everything playable offline
- [ ] More lyric sources than the seven we have. The source survey found no free source verified to add Arabic-script word timing; the candidate with an explicit Arabic and word-timing claim is paid and requires a server. No provider has been added.

## Already implemented

- [x] Songs whose titles say Remastered, Live or feat. now get their lyrics
- [x] Words appear even when nobody has timed them
- [x] A doubtful match shows the words without pretending to know the timing
- [x] Lyrics readable on every album cover
- [x] The highlight moves smoothly instead of jumping once a second
- [x] The sheet scrolls before a line is sung, not after
- [x] Words fill in one at a time where the timing exists
- [x] Scrolling stops at the last line
- [x] The word-by-word lyrics Apple itself uses are now accepted
- [x] The shelf, standing in wrapped rows of planks that fill the window, with tape widths based on album track count, not measured runtime
- [x] Keyboard focus you can actually see
- [x] Library opens on Albums, where the shelf is
- [x] The volume knob's focus ring is drawn as a ring
- [x] Playlists stand on the shelf as mixtapes
- [x] The lyrics button is in the transport row
- [x] Every lyric line is reachable from the keyboard
- [x] The lyric panel distinguishes loading, no lyrics, and lookup failure, with retry on failure
- [x] The lyrics sheet can be shown at the minimum window size without scrolling the page; its lyric text scrolls inside the sheet
- [x] An update check at the top right offers a newer version
- [x] Picks up where you left off
- [x] Arabic-script lyrics are preferred for tracks whose title or artist metadata is Arabic when available
- [x] The shelf does not take focus on its own when it opens or scrolls

## Not planned

Downloading or decrypting audio from any streaming service.
