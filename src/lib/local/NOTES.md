# The local library: where it stands, and what the next half must settle

## What pages over what

The album view and the crate page over **albums**, not tracks. `local_albums` answers a page of
albums in album artist then album order, and an album is never cut in half; paging by track put
the first files in path order on a page and sorted that page, so an album could appear in two
places, neither of them right. `local_tracks` is the within-one-album read: it takes the album key
and returns that album's tracks in playing order, and it is not paged. The A-Z rail indexes albums
through `albumRail`, one entry per album whatever its track count.

## Duplication that must not survive the interface half

`src/lib/local/index.ts` still carries `albums()` and `albumTracks()` and their tests, written
before the Rust side did that work. The app now calls the Rust versions through `local_albums` and
`local_tracks`. The TypeScript copies are kept only because the tests that describe the filing
rules live there, and leaving both in place is how the two drift apart. When the interface half
lands, either delete the TypeScript pair with its tests or route the Rust side through them.
Do not leave both.

## Not done here

Nothing in the interface: no screens, no styles, no wiring to the shelf or the crate. That waits on
the theme chain and the spec that governs it, and it is not this branch's to interpret.
