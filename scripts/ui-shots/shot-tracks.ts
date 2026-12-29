import type { Track } from "../../src/lib/playback";

/**
 * The two records the launch page's shell pair is shot with: one warm cover, one cold, so the
 * cassette's shell (which takes its colour from the cover) is visibly a different colour in the
 * two frames. Nothing else about the two shots differs.
 *
 * They live in one module because two stubs have to agree on them: the session says what is
 * playing, and the lyrics stub has to answer for that same track or the label prints no sung line.
 */
export const SHOT_TRACKS: Record<string, Track> = {
  a: {
    id: "spotify:track:low-tide",
    title: "Low Tide",
    artist: "Marina Fell",
    album: "Low Tide",
    albumId: "spotify:album:low-tide",
    artworkUrl: "./fixtures/cover-1.jpg",
    durationMs: 214_000,
  },
  b: {
    id: "spotify:track:blue-hour",
    title: "Blue Hour",
    artist: "Hana Sato",
    album: "Blue Hour",
    albumId: "spotify:album:blue-hour",
    artworkUrl: "./fixtures/cover-17.jpg",
    durationMs: 232_000,
  },
};

/**
 * A sheet per record. Two frames of two different songs printing the same line is the first thing
 * a careful reader notices, and it undercuts the only thing the pair is claiming.
 */
export const SHOT_LYRICS: Record<string, readonly string[]> = {
  a: [
    "Salt on the window and the tide coming in",
    "Nobody calls and the kettle goes cold",
    "I keep the door open for the sound of the sea",
    "Every winter here is longer than the last",
  ],
  b: [
    "The street goes blue before the lamps come on",
    "Half the town asleep and the other half gone",
    "I count the windows that are still awake",
    "And the hour holds its breath until the morning",
  ],
};

/** The record the page asked for with `?track=`, or null when it asked for none. */
export function shotTrack(): Track | null {
  if (typeof location === "undefined") return null;
  const wanted = new URLSearchParams(location.search).get("track");
  return (wanted && SHOT_TRACKS[wanted]) || null;
}
