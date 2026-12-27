import appMark from "../../src-tauri/icons/icon.png";
import type { PlaybackSnapshot } from "./playback";

type MediaMetadataInit = {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: { src: string }[];
};

type MediaSessionTarget = {
  metadata: unknown;
  playbackState: "none" | "paused" | "playing";
};

/** The parts of the browser the media session is reached through. */
export type MediaSessionHost = {
  mediaSession?: MediaSessionTarget;
  MediaMetadata?: new (init: MediaMetadataInit) => unknown;
};

/**
 * Keep the system media controls in step with playback.
 *
 * Windows takes the transport popup, the lock screen and the keyboard media
 * keys from the media session, not from the window, so without this the
 * session falls back to the page title and the controls read "Cassette" where
 * the song should be. Both engines publish the same snapshot, so this reads
 * the snapshot alone: it cannot be right on one engine and stale on the other.
 */
export function syncMediaSession(
  snapshot: PlaybackSnapshot,
  host: MediaSessionHost = globalThis as unknown as MediaSessionHost,
): void {
  const session = host.mediaSession;
  if (!session) return;

  const track = snapshot.track;
  if (!track) {
    session.metadata = null;
    session.playbackState = "none";
    return;
  }

  const Metadata = host.MediaMetadata;
  if (Metadata) {
    session.metadata = new Metadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      // A track with no cover still gets something: the system panel shows a
      // blank square otherwise, and the app mark reads better than that.
      artwork: [{ src: track.artworkUrl ?? appMark }],
    });
  }
  session.playbackState = snapshot.playing ? "playing" : "paused";
}
