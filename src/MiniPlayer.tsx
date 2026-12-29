import { useState } from "react";
import { formatTime } from "./lib/format";
import type { Repeat, Track } from "./lib/playback";
import "./mini-player.css";

/**
 * The player with the deck folded away: cover, title, one seek bar and the same five keys.
 *
 * One component for both places it is shown. It owns no playback state of its own: every value
 * comes in as a prop and every press goes out as a callback, so the tray window and the main
 * window draw the same surface and cannot disagree about a button, a label or what Play does.
 */
export function MiniPlayer({
  track, playing, pausable, position, duration, shuffle, repeat, ready, draft, setDraft,
  onSeek, onToggle, onPrevious, onNext, onShuffle, onRepeat,
}: {
  track: Track | null;
  playing: boolean;
  /** Whether the play key offers Pause. Differs from `playing` under a pulled tape. */
  pausable: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat: Repeat;
  ready: boolean;
  draft: number | null;
  setDraft: (value: number | null) => void;
  onSeek: (positionMs: number) => void;
  onToggle: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onShuffle: (next: boolean) => void;
  onRepeat: (next: Repeat) => void;
}) {
  // A cover that fails to load falls back to the plain box rather than a broken glyph: the
  // surface is small and a torn image in it reads as the app being broken, not the album.
  const [failedCover, setFailedCover] = useState<string | null>(null);
  const disabled = !track || !ready;
  // The cover here is 56px drawn, so the 160px card variant covers it at 2x and the 640 that
  // the deck draws with is six times the pixels for a square smaller than a thumbnail.
  const cover = track?.leadArtworkUrl ?? track?.artworkUrl;

  return (
    <section className="mini" aria-label="Now playing">
      <div className="mini-cover">
        {cover && failedCover !== cover ? (
          <img
            src={cover}
            alt=""
            width={56}
            height={56}
            onError={() => setFailedCover(cover)}
          />
        ) : (
          // Nothing to show is still a cassette: the same charcoal shell the shelf draws, so an
          // empty popup reads as a deck with no tape on it rather than as a grey hole.
          <span className="mini-tape" aria-hidden="true">
            <svg viewBox="0 0 56 56" focusable="false">
              <rect x="4" y="10" width="48" height="36" rx="3" fill="#2b3036" stroke="#0e1012" strokeWidth="1.5" />
              <rect x="8" y="14" width="40" height="14" rx="1.5" fill="#f7f8f8" opacity=".92" />
              <circle cx="18" cy="34" r="6" fill="#0e1012" opacity=".55" />
              <circle cx="38" cy="34" r="6" fill="#0e1012" opacity=".55" />
              <circle cx="18" cy="34" r="2.4" fill="#c5c9cc" />
              <circle cx="38" cy="34" r="2.4" fill="#c5c9cc" />
              <rect x="24" y="31.5" width="8" height="5" rx="1" fill="#c5c9cc" opacity=".7" />
            </svg>
          </span>
        )}
        {/* Over the cover, not at the end of the title: a long name truncates, and a state
            label that truncates with it is a state label nobody sees. Only when there is a tape
            to be paused: "PAUSED" over an empty deck is a state with nothing to be in. */}
        {track && !playing ? <span className="mini-state">Paused</span> : null}
      </div>

      <div className="mini-body">
        <p className="mini-title" title={track?.title}>
          {track?.title ?? "No tape on the deck"}
        </p>
        {track ? (
          <p className="mini-artist" title={track.artist}>
            {track.artist}
          </p>
        ) : (
          <p className="mini-hint">Open Cassette to put something on</p>
        )}

        {track ? (
        <div className="mini-timeline">
          <span className="counter">{duration > 0 ? formatTime(position) : "0:00"}</span>
          <input
            type="range"
            min={0}
            max={Math.max(duration, 1)}
            step={1000}
            value={Math.min(position, Math.max(duration, 1))}
            disabled={disabled || !duration}
            aria-label="Seek"
            aria-valuetext={duration ? `${formatTime(position)} of ${formatTime(duration)}` : undefined}
            style={{ "--fill": `${duration ? (position / duration) * 100 : 0}%` } as React.CSSProperties}
            onChange={(event) => setDraft(Number(event.target.value))}
            onPointerUp={() => {
              if (draft !== null) onSeek(draft);
              setDraft(null);
            }}
            onKeyUp={() => {
              if (draft !== null) onSeek(draft);
              setDraft(null);
            }}
            onBlur={() => {
              if (draft !== null) onSeek(draft);
              setDraft(null);
            }}
          />
          <span className="counter">{duration > 0 ? formatTime(duration) : "--:--"}</span>
        </div>
        ) : null}
      </div>

      <div className="mini-keys">
        <button
          className="key"
          aria-label="Shuffle playback"
          aria-pressed={shuffle}
          disabled={!ready}
          onClick={() => onShuffle(!shuffle)}
        >
          Shuffle
        </button>
        <button className="key" aria-label="Previous track" disabled={!ready} onClick={onPrevious}>
          Back
        </button>
        <button
          className="key primary"
          aria-label={pausable ? "Pause playback" : "Play playback"}
          disabled={!ready}
          onClick={onToggle}
        >
          {pausable ? "Pause" : "Play"}
        </button>
        <button className="key" aria-label="Next track" disabled={!ready} onClick={onNext}>
          Next
        </button>
        <button
          className="key"
          aria-label={`Repeat mode: ${repeat === "one" ? "one track" : repeat === "all" ? "all tracks" : "off"}`}
          aria-pressed={repeat !== "off"}
          disabled={!ready}
          onClick={() => onRepeat(repeat === "off" ? "all" : repeat === "all" ? "one" : "off")}
        >
          {repeat === "one" ? "Repeat 1" : repeat === "all" ? "Repeat all" : "Repeat"}
        </button>
      </div>
    </section>
  );
}
