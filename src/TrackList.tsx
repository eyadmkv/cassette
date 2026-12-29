import type { Track } from "./lib/playback";
import { formatTime } from "./lib/format";
import { LikeButton } from "./LikeButton";

export function TrackList({
  tracks,
  currentUri,
  onPlay,
  onQueue,
  empty = "No tracks here.",
  label,
  hideArtist = false,
  like,
  onHover,
}: {
  tracks: Track[];
  currentUri?: string;
  onPlay: (tracks: Track[], startUri?: string) => void;
  onQueue?: (uri: string) => void;
  empty?: string;
  /** What the index cell prints instead of a plain count, such as A1 for a record side. */
  label?: (index: number) => string;
  /** A page that already names the artist and the album does not repeat them on every row. */
  hideArtist?: boolean;
  /**
   * The heart, on the screens that know a song's saved state. `saved` returns null
   * where the screen does not know, so the button says so instead of guessing.
   */
  like?: {
    saved: (id: string) => boolean | null;
    canModify: boolean;
    onToggle: (id: string, next: boolean) => void;
  };
  /**
   * Which row the hand or the keyboard is on, so a panel beside the list can follow it.
   *
   * Only arriving is reported here. Leaving belongs to the caller, because the panel this drives
   * usually sits outside the list: a list that closed the panel the moment the pointer left it
   * made the panel unreachable, which is how a heart inside it became unclickable.
   */
  onHover?: (id: string | null) => void;
}) {
  if (!tracks.length) return <p>{empty}</p>;
  return (
    <ol className="tracklist" aria-label="Tracks">
      {tracks.map((track, index) => {
        const current = track.id === currentUri;
        return (
          <li
            key={`${track.id}-${index}`}
            onMouseEnter={onHover ? () => onHover(track.id) : undefined}
          >
            <button
              className="track"
              aria-current={current ? "true" : undefined}
              aria-label={`Play ${track.title} by ${track.artist}`}
              onClick={() => onPlay(tracks, track.id)}
              onFocus={onHover ? () => onHover(track.id) : undefined}
            >
              <span className="track-index">{current ? "▶" : label ? label(index) : index + 1}</span>
              <span className="track-main">
                <strong>{track.title}</strong>
                {hideArtist ? null : (
                  <small>
                    {track.artist}
                    {track.album ? ` — ${track.album}` : ""}
                  </small>
                )}
              </span>
              <span className="track-time">{formatTime(track.durationMs)}</span>
            </button>
            {onQueue && (
              <button
                type="button"
                className="queue-button"
                aria-label={`Add ${track.title} to the queue`}
                onClick={() => onQueue(track.id)}
              >
                Queue
              </button>
            )}
            {like && (
              <LikeButton
                title={track.title}
                saved={like.saved(track.id)}
                canModify={like.canModify}
                onToggle={(next) => like.onToggle(track.id, next)}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
