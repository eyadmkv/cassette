import { useEffect, useMemo, useRef, useState } from "react";
import { Cassette } from "./Cassette";
import { VolumeKnob } from "./VolumeKnob";
import { formatTime } from "./lib/format";
import { throttle } from "./lib/throttle";
import { SpineArt } from "./SpineArt";
import { LyricsPanel } from "./LyricsPanel";
import { LikeButton } from "./LikeButton";
import { useTrackTransition } from "./useTrackTransition";
import "./shelf.css";
import "./deck.css";
import { shouldOfferPlayHere, type PlaybackEngine, type PlaybackSnapshot, type Track } from "./lib/playback";

/** The deck. It reads its own palette from the cover on the label. */
export function NowPlaying({
  pulled, track, playing, pausable, position, duration, snapshot, engine, draft, setDraft, run, toggle,
  like,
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
  /** The record's saved state and the one control that changes it. Absent for a file on disk. */
  like?: { saved: boolean | null; canModify: boolean; onToggle: (next: boolean) => void };
}) {
  const deck = useRef<HTMLElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // A step in the transport, so the tape winds to where it now is instead of cutting to it.
  const [wind, setWind] = useState<{ direction: 1 | -1; seq: number; at: number } | null>(null);
  const step = (direction: 1 | -1) =>
    setWind((was) => ({ direction, seq: (was?.seq ?? 0) + 1, at: Date.now() }));
  const [sungLine, setSungLine] = useState<{ text: string; startMs: number } | null>(null);
  const [plainLyrics, setPlainLyrics] = useState(false);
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
        {/* The playing tape and its J-card, on a ledge of the same wood as the shelf. With
            nothing to stand on it the ledge takes no height at all: an empty band with a
            hairline under it reads as a layout that failed, not as nothing playing. */}
        {(current || previous) && (
        <div className="ledge">
          <div className="ledge-case" aria-hidden="true">
            {[previous, current].map((side, index) => {
              // The spine is the widest this cover is ever drawn on the deck, at 159px, and it
              // is drawn twice from one URL: the picture and the palette. The 300 variant
              // answers both; the 640 is the label window's and the media panel's copy.
              const art = side ? side.leadArtworkUrl ?? side.artworkUrl : undefined;
              const showing = current ? current.leadArtworkUrl ?? current.artworkUrl : undefined;
              return side && (index === 1 || art !== showing) ? (
                // A track with no artwork still draws its tape, plain, with the title on the
                // label: the cassette is the app's identity and it must not vanish because
                // Spotify sent no cover for this one.
                <span
                  key={art ?? `plain-${index}`}
                  className={`ledge-spine ${index ? "is-entering" : "is-leaving"}`}
                >
                  <SpineArt url={art} title={side.title} artist={side.artist} />
                </span>
              ) : null;
            })}
          </div>
          <div className="jcard">
            {current && (
              <>
                <strong dir="auto">{current.title}</strong>
                <span dir="auto">{current.artist}</span>
              </>
            )}
            {/* The record's own heart, here rather than in the transport row: that row belongs to
                the machine, and a seventh key would unbalance it. */}
            {current && like ? (
              <LikeButton
                title={current.title}
                saved={like.saved}
                canModify={like.canModify}
                onToggle={like.onToggle}
              />
            ) : null}
          </div>
          <div className="ledge-plank wood" aria-hidden="true" />
        </div>
        )}

        <div className="well">

          <Cassette
            track={current}
            previous={previous}
            progress={duration ? Math.min(position / duration, 1) : 0}
            duration={duration}
            anchor={snapshot.positionAnchor ?? null}
            wind={wind}
            playing={playing}
            sungLine={sungLine?.text ?? null}
            onOpenLyrics={() => setSheetOpen(true)}
            plainLyrics={plainLyrics}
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
            onClick={() => {
              step(-1);
              void run(engine?.previous());
            }}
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
            onClick={() => {
              step(1);
              void run(engine?.next());
            }}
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
          onTiming={(state) => setPlainLyrics(state === "plain")}
        />
      </section>
  );
}
