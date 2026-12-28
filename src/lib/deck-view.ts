import type { PlaybackEngine, PlaybackSnapshot, Track } from "./playback";
import { fillTrackFields } from "./playback";

/** A tape sent from the shelf, and the track that was on the deck at the time. */
export type ShelfPreview = {
  track: Track;
  previousId: string | null;
  /** Where the tape was left, when it is being brought back rather than pulled. */
  positionMs?: number;
};

/** True once the engine reports something that replaces the pulled tape's preview. */
export function isTaken(preview: ShelfPreview, { track, playing }: PlaybackSnapshot): boolean {
  if (!track) return false;
  // A tape whose first track was already loaded keeps the id and only starts.
  return track.id !== preview.previousId || (playing && track.albumId === preview.track.id);
}

/**
 * What the deck shows. A pulled tape is only being looked at, so until the engine
 * takes it the reels are still and there is no position or length to report. The
 * play key stays with whatever the engine has, so old music can still be paused.
 */
export function deckView(preview: ShelfPreview | null, snapshot: PlaybackSnapshot, draft: number | null) {
  if (preview && !isTaken(preview, snapshot)) {
    return {
      pulled: true,
      track: preview.track,
      playing: false,
      position: preview.positionMs ?? 0,
      duration: preview.positionMs === undefined ? 0 : preview.track.durationMs,
      pausable: snapshot.playing,
      // With nothing loaded there is nothing to resume, so Play starts the tape.
      startUri: snapshot.track || snapshot.playing ? undefined : preview.track.id,
    };
  }
  const { playing } = snapshot;
  // The engine has taken the tape, but its first report of the same track may
  // describe it more thinly than the preview does (a restored tape carries its
  // isrc, disc number, popularity and web URL with it). Fields the engine has
  // not supplied yet stay filled from the preview instead of being dropped the
  // moment the preview stops being shown; a different track is untouched.
  const track = preview ? fillTrackFields(snapshot.track, preview.track) : snapshot.track;
  return {
    pulled: false,
    track,
    playing,
    position: draft ?? snapshot.positionMs,
    duration: snapshot.durationMs || track?.durationMs || 0,
    pausable: playing,
    startUri: undefined,
  };
}

/**
 * The play key and Space.
 *
 * A pulled tape starts on one track, and Spotify will not take a track as a context: handed to
 * /me/player/play as context_uri it answers 400 "Non supported context uri" and nothing plays.
 * A single track goes in uris; a playlist or an album goes as the context it is.
 */
export function toggleDeck(engine: PlaybackEngine, view: ReturnType<typeof deckView>): Promise<void> {
  if (view.startUri) {
    return isTrackUri(view.startUri) ? engine.playTracks([view.startUri]) : engine.playContext(view.startUri);
  }
  return view.pausable ? engine.pause() : engine.play();
}

/** A track is addressed as a uri in uris, never as a context. */
export function isTrackUri(uri: string): boolean {
  return uri.startsWith("spotify:track:") || uri.startsWith("spotify:local:");
}
