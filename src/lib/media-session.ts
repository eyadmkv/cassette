import appMark from "../../src-tauri/icons/icon.png";
import { positionAt } from "./lyrics/clock";
import type { PlaybackSnapshot } from "./playback";

type MediaMetadataInit = {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: { src: string }[];
};

type PositionState = { duration: number; playbackRate: number; position?: number };

type MediaSessionTarget = {
  metadata: unknown;
  playbackState: "none" | "paused" | "playing";
  setActionHandler?: (action: string, handler: (() => void) | null) => void;
  setPositionState?: (state?: PositionState) => void;
};

/** The transport the system's own keys are allowed to drive. */
export type MediaActions = {
  play?: () => void;
  pause?: () => void;
  next?: () => void;
  previous?: () => void;
  stop?: () => void;
};

/** The session's name for each of those, in the order Windows asks for them. */
const ACTIONS: { action: string; key: keyof MediaActions }[] = [
  { action: "play", key: "play" },
  { action: "pause", key: "pause" },
  { action: "nexttrack", key: "next" },
  { action: "previoustrack", key: "previous" },
  { action: "stop", key: "stop" },
];

/** The parts of the browser the media session is reached through. */
export type MediaSessionHost = {
  mediaSession?: MediaSessionTarget;
  MediaMetadata?: new (init: MediaMetadataInit) => unknown;
};

/**
 * Give the hardware media keys something to do.
 *
 * Windows already routes the keys into this app's media session, because the session is what it
 * takes the transport popup, the lock screen and the keyboard keys from. Publishing the track is
 * only half of it: a press that reaches the session calls a handler, and with no handler the key
 * is swallowed. This registers those handlers, and registers `null` for anything the app cannot
 * do, so a key never fires a handler that belongs to a session that has gone.
 *
 * No global shortcut is involved: a shortcut would sit beside the path Windows is already driving
 * and could handle one press twice, or take it from whichever app has focus.
 */
export function attachMediaActions(
  actions: MediaActions,
  host: MediaSessionHost = globalThis as unknown as MediaSessionHost,
): void {
  const session = host.mediaSession;
  if (!session?.setActionHandler) return;
  for (const { action, key } of ACTIONS) {
    const handler = actions[key];
    session.setActionHandler(action, handler ? () => handler() : null);
  }
}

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
    // No tape on the deck means no position to show: an empty scrubber is the truth here.
    try {
      session.setPositionState?.();
    } catch {
      // Clearing is best effort; a session that refuses it keeps whatever it last had.
    }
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

  // The system's own scrubber - the one in the volume flyout, on the lock screen and under the
  // media keys - reads its position from here and nowhere else. Without it the panel sits empty
  // while the app's own bar moves, which is what it has been doing.
  //
  // The position comes from the snapshot's anchor through the same clock the lyrics use, so the
  // two cannot disagree; and it is published on every snapshot rather than once per track, so it
  // keeps up as the song plays. Windows runs the position forward from the rate it is given, so
  // nothing here needs a timer of its own.
  const duration = snapshot.durationMs / 1000;
  const anchor = snapshot.positionAnchor;
  const position = anchor
    ? positionAt(anchor, Date.now(), snapshot.durationMs)
    : snapshot.positionMs;
  try {
    if (duration > 0) {
      session.setPositionState?.({
        duration,
        // A rate of zero is not allowed, and a paused session does not advance anyway.
        playbackRate: Math.max(anchor?.speed ?? 1, 1),
        position: Math.min(Math.max(position, 0) / 1000, duration),
      });
    } else {
      session.setPositionState?.();
    }
  } catch {
    // The spec throws on a duration of zero or a position past the end. Neither is worth
    // taking the panel down for: the track and the state are already published.
  }
}
