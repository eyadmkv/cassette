import { useEffect, useMemo, useRef, useState } from "react";
import { Cassette } from "./Cassette";
import { VolumeKnob } from "./VolumeKnob";
import { formatTime } from "./lib/format";
import { throttle } from "./lib/throttle";
import { SpineArt } from "./SpineArt";
import { LyricsPanel } from "./LyricsPanel";
import { useTrackTransition } from "./useTrackTransition";
import "./shelf.css";
import "./deck.css";
import { shouldOfferPlayHere, type PlaybackEngine, type PlaybackSnapshot, type Track } from "./lib/playback";

/** The deck. It reads its own palette from the cover on the label. */
export function NowPlaying({
  pulled, track, playing, pausable, position, duration, snapshot, engine, draft, setDraft, run, toggle,
}: {
  /** A shelf tape on show that the engine has not taken. */
  pulled: boolean;
  track: Track | null;
  playing: boolean;
  /** Whether the play key offers Pause. Differs from `playing` under a pulled tape. */
  pausable: boolean;
  position: number;

  duration: number;
  snapshot: PlaybackSnapshot;
  engine: PlaybackEngine | null;
  draft: number | null;
  setDraft: (value: number | null) => void;
  run: (action: Promise<unknown> | undefined) => Promise<void>;
  toggle: () => void;
}) {
  const deck = useRef<HTMLElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sungLine, setSungLine] = useState<{ text: string; startMs: number } | null>(null);
  const { current, previous } = useTrackTransition(track, deck);
  const ready = snapshot.connection === "ready";

  // Space out volume commands while the knob is dragged; the last one always lands.
  const volume = useMemo(
    () => throttle<number>((value) => void run(engine?.setVolume(value)), 150),
    [engine, run],
  );
  useEffect(() => () => volume.cancel(), [volume]);


  return (
    <section
        className={`deck${sheetOpen ? " has-sheet" : ""}`}
        aria-label="Cassette deck"
        ref={deck}
      >
        {/* The playing tape and its J-card, on a ledge of the same wood as the shelf.
            Only the artwork is hidden from a screen reader: the note on the label is a button,
            and a focusable control inside aria-hidden is one nobody can hear. */}
        <div className="ledge">
          <div className="ledge-case" aria-hidden="true">
            {[previous, current].map((side, index) =>
              side?.artworkUrl && (index === 1 || side.artworkUrl !== current?.artworkUrl) ? (
                <span
                  key={side.artworkUrl}
                  className={`ledge-spine ${index ? "is-entering" : "is-leaving"}`}
                >
                  <SpineArt url={side.artworkUrl} title={side.title} artist={side.artist} />
                </span>
              ) : null,
            )}
          </div>
          <div className="jcard">
            {current && (
              <div className="jcard-title" aria-hidden="true">
                <strong dir="auto">{current.title}</strong>
                <span dir="auto">{current.artist}</span>
              </div>
            )}
            {/* The space a tape label kept for a note, carrying the line being sung. */}
            <button
              type="button"
              className="jcard-line"
              tabIndex={sungLine ? 0 : -1}
              aria-hidden={sungLine ? undefined : true}
              aria-expanded={sheetOpen}
              aria-label={sungLine ? `Open the lyrics at ${sungLine.text}` : undefined}
              onClick={() => setSheetOpen(true)}
            >
              {sungLine?.text ?? ""}
            </button>
          </div>
          <div className="ledge-plank wood" aria-hidden="true" />
        </div>

        <div className="well">

          <Cassette
            track={current}
            previous={previous}
            progress={duration ? Math.min(position / duration, 1) : 0}
            playing={playing}
            volume={
              <VolumeKnob
                value={snapshot.volume}
                disabled={!ready}
                onChange={volume.push}
                onCommit={volume.flush}
              />
            }
          />
        </div>


        <p className="sr-only" role="status" aria-live="polite">
          {!track
            ? "Nothing is playing."
            : pulled
              ? `${track.title} by ${track.artist} is off the shelf. Not playing.`
              : `Now playing ${track.title} by ${track.artist}`}
        </p>

        {shouldOfferPlayHere(snapshot.activeDevice) && (
          <p className="notice" role="status">
            Spotify is playing on {snapshot.activeDevice?.name}.{" "}
            <button className="text" onClick={() => void run(engine?.playHere())}>
              Play here instead
            </button>
          </p>
        )}

        <div className="timeline">
          {duration > 0 && <span className="counter">{formatTime(position)}</span>}
          <input

            type="range"
            min={0}
            max={Math.max(duration, 1)}
            step={1000}
            value={Math.min(position, Math.max(duration, 1))}
            disabled={!track || !ready || !duration}
            aria-label="Seek"
            aria-valuetext={duration ? `${formatTime(position)} of ${formatTime(duration)}` : undefined}
            style={{ "--fill": `${duration ? (position / duration) * 100 : 0}%` } as React.CSSProperties}
            onChange={(event) => setDraft(Number(event.target.value))}
            onPointerUp={() => {
              if (draft !== null) void run(engine?.seek(draft));
              setDraft(null);
            }}
            onKeyUp={() => {
              if (draft !== null) void run(engine?.seek(draft));

              setDraft(null);
            }}
            onBlur={() => {
              if (draft !== null) void run(engine?.seek(draft));
              setDraft(null);
            }}
          />
          {duration > 0 && <span className="counter">{formatTime(duration)}</span>}
        </div>

        <div className="keys">
          <button
            className="key"
            aria-label="Shuffle playback"
            aria-pressed={snapshot.shuffle}
            disabled={!ready}
            onClick={() => void run(engine?.setShuffle(!snapshot.shuffle))}
          >
            Shuffle
          </button>

          <button
            className="key"
            aria-label="Previous track"
            disabled={!ready}
            onClick={() => void run(engine?.previous())}
          >
            Back
          </button>
          <button
            className="key primary"
            aria-label={pausable ? "Pause playback" : "Play playback"}
            disabled={!ready}
            onClick={toggle}
          >
            {pausable ? "Pause" : "Play"}
          </button>
          <button
            className="key"
            aria-label="Next track"
            disabled={!ready}
            onClick={() => void run(engine?.next())}
          >
            Next
          </button>
          <button
            className="key"
            aria-label={`Repeat mode: ${snapshot.repeat === "one" ? "one track" : snapshot.repeat === "all" ? "all tracks" : "off"}`}
            aria-pressed={snapshot.repeat !== "off"}
            disabled={!ready}
            onClick={() =>
              void run(
                engine?.setRepeat(

                  snapshot.repeat === "off" ? "all" : snapshot.repeat === "all" ? "one" : "off",
                ),
              )
            }
          >
            {snapshot.repeat === "one" ? "Repeat 1" : snapshot.repeat === "all" ? "Repeat all" : "Repeat"}
          </button>
          <button
            className="key key-lyrics"
            aria-label="Lyrics"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen((open) => !open)}
          >
            Lyrics
          </button>
        </div>

        <LyricsPanel
          track={pulled ? null : track}
          anchor={snapshot.positionAnchor ?? null}
          playing={snapshot.playing}
          onSeek={(positionMs) => void run(engine?.seek(positionMs))}
          open={sheetOpen}
          onSungLine={setSungLine}
        />
      </section>
  );
}
