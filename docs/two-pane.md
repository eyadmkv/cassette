# The track-list screens: two panes, the hovered record, and the like button

> **Relayed by Main at 2:28am on 29 December 2026, from the user's own messages the night
> before.** This is a summary, not his words verbatim. Where this document and his messages
> disagree, his messages win, and the difference is worth writing back into this file.

## The two panes

The track-list screens get two panes.

- **The track list moves to the right.**
- **A detail panel sits on the left.**
- **Hovering a track fills the left panel** with that track's album art, its artist, the like
  button, the duration, and a list of similar tracks.
- **The cassette above takes its colours from the hovered cover**, so the tape, the panel and the
  label all say the same record.

## The tape

Relayed in the same message: the cassette is redrawn at 2.6:1 from a photograph he sent. Shell
with its seam and four screws, a paper label across the top, two spool windows with wound tape and
spindle teeth, a counter window between them with a printed scale, and a trapezoid notch along the
bottom with the red tape showing. That drawing exists in `TopTape.tsx` and `tape-top.css`.

## The heart

The like button is a real one, wired to Spotify: `PUT /me/tracks` to like a track and
`DELETE /me/tracks` to unlike it, behind the `user-library-modify` scope, which he explicitly
approved.

**If the token comes back without that scope, the heart shows read-only.** It must not error, and
it must not pretend the track is not liked.

## Known defects

Two, as reported at 2:28am. Nothing here asserts their cause.

1. The tape takes the hovered colour only partly: teal at the top of the shell, fading to the old
   gold at the bottom.
2. The label keeps reading "Liked songs" while the panel shows a different record.

## Out of scope

This is a change to **the track-list screens**. It is not a new global app frame.

- **The deck does not move.** It is not relocated into a pane, and the app's frame does not become
  a library column beside a deck column.
- Nothing here changes the shell, the header, the navigation, or which route the deck appears on.

One lane has already read this brief as a global library-and-deck frame and proposed moving the
deck. That is not what this is, and the deck staying put is the part to hold on to.
