import type { Track } from "./lib/playback";
import { formatTime } from "./lib/format";

export function TrackList({
  tracks,
  currentUri,
  onPlay,
  onQueue,
  empty = "No tracks here.",
  label,
  hideArtist = false,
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
}) {
  if (!tracks.length) return <p>{empty}</p>;
  return (
    <ol className="tracklist" aria-label="Tracks">
      {tracks.map((track, index) => {
        const current = track.id === currentUri;
        return (
          <li key={`${track.id}-${index}`}>
            <button
              className="track"
              aria-current={current ? "true" : undefined}
              aria-label={`Play ${track.title} by ${track.artist}`}
              onClick={() => onPlay(tracks, track.id)}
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
          </li>
        );
      })}
    </ol>
  );
}
