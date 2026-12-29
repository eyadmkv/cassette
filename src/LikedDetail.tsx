import { Artwork } from "./Artwork";
import { LikeButton } from "./LikeButton";
import { formatTime } from "./lib/format";
import { tapeCountLabel } from "./lib/tape-count";
import type { Track } from "./lib/playback";
import "./liked-panes.css";

/**
 * The left half of the Liked songs screen: whatever record the hand is on.
 *
 * It follows the pointer down the list on the right. With nothing under the hand it shows the
 * collection itself, which is a real thing to show and not an empty box: what the list is, how
 * much of it is loaded, and the one instruction the screen needs.
 */
export function LikedDetail({
  track,
  covers = [],
  loaded,
  total,
  more,
  canModify,
  onToggleSave,
  similar,
  similarHeading,
}: {
  /** The record the pointer is on, or null when it is on nothing. */
  track: Track | null;
  /** Covers from the collection, for the stack the collection card shows in place of one. */
  covers?: string[];
  /** How many songs the list has so far. */
  loaded: number;
  /** The whole collection, when it is larger than what has loaded. */
  total?: number | null;
  /** Whether the collection has more pages than have loaded. */
  more?: boolean;
  canModify: boolean;
  onToggleSave: (id: string, next: boolean) => void;
  /** Other records that belong beside this one, already chosen by the caller. */
  similar: Track[];
  similarHeading: string;
}) {
  if (!track) {
    return (
      <aside className="detail-panel is-collection" aria-label="Liked songs">
        {/* Not one cover, because the collection is not one record: the first few, stacked the
            way they sit on a shelf. A single flat square here reads as a cover that failed. */}
        <div className="detail-stack" aria-hidden="true">
          {[0, 1, 2].map((position) => (
            <div key={position} className={`detail-sleeve is-${position}`}>
              {covers[position] ? <img src={covers[position]} alt="" /> : null}
            </div>
          ))}
        </div>
        <h2 className="detail-title">Liked songs</h2>
        <p className="detail-meta">
          {tapeCountLabel(loaded, total, more)}
        </p>
        <p className="detail-hint">Point at a song to see the record it belongs to.</p>
      </aside>
    );
  }

  return (
    <aside className="detail-panel" aria-label={`${track.title} by ${track.artist}`}>
      <Artwork
        src={track.artworkUrl}
        alt=""
        className="detail-art"
        fallback={<div className="detail-art is-blank" aria-hidden="true" />}
      />
      <h2 className="detail-title">{track.title}</h2>
      <p className="detail-artist">{track.artist}</p>
      {track.album ? <p className="detail-album">{track.album}</p> : null}
      <div className="detail-actions">
        <span className="detail-duration">{formatTime(track.durationMs)}</span>
        <LikeButton
          title={track.title}
          saved
          canModify={canModify}
          onToggle={(next) => onToggleSave(track.id, next)}
        />
      </div>
      {similar.length ? (
        <section className="detail-similar" aria-label={similarHeading}>
          <h3>{similarHeading}</h3>
          <ul>
            {similar.map((other) => (
              <li key={other.id}>
                <strong>{other.title}</strong>
                <small>{other.artist}</small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}
