import { useEffect, useMemo, useState } from "react";
import { Cassette } from "./Cassette";
import { VolumeKnob } from "./VolumeKnob";
import { formatTime } from "./lib/format";
import { paletteFromArtwork } from "./lib/artwork-color";
import { DEFAULT_PALETTE, type Palette } from "./lib/palette";
import { throttle } from "./lib/throttle";
import { shouldOfferPlayHere, type PlaybackEngine, type PlaybackSnapshot, type Track } from "./lib/playback";

/** The deck. It reads its own palette from the cover on the label. */
export function NowPlaying({
  track, playing, position, duration, snapshot, engine, draft, setDraft, run, toggle,
}: {
  track: Track | null;
  playing: boolean;
  position: number;

  duration: number;
  snapshot: PlaybackSnapshot;
  engine: PlaybackEngine | null;
  draft: number | null;
  setDraft: (value: number | null) => void;
  run: (action: Promise<unknown> | undefined) => Promise<void>;
  toggle: () => void;
}) {
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE);
  const ready = snapshot.connection === "ready";
  const artworkUrl = track?.artworkUrl;

  useEffect(() => {
    if (!artworkUrl) {
      setPalette(DEFAULT_PALETTE);
      return;

    }
    let live = true;
    void paletteFromArtwork(artworkUrl).then((next) => {
      if (live) setPalette(next ?? DEFAULT_PALETTE);
    });
    return () => {
      live = false;
    };
  }, [artworkUrl]);

  // Space out volume commands while the knob is dragged; the last one always lands.
  const volume = useMemo(
    () => throttle<number>((value) => void run(engine?.setVolume(value)), 150),
    [engine, run],
  );
  useEffect(() => () => volume.cancel(), [volume]);


  return (
    <section
        className="deck"
        aria-label="Cassette deck"
        style={
          {
            "--color-accent": palette.accent,
            "--color-accent-hover": palette.accentDeep,
            "--color-accent-deep": palette.accentDeep,
            "--color-accent-ondark": palette.onDark,
            "--on-accent": palette.onAccent,
          } as React.CSSProperties
        }
      >
        <div className="well">

          <Cassette
            track={track}
            progress={duration ? Math.min(position / duration, 1) : 0}
            playing={playing}
            palette={palette}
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
          {track ? `Now playing ${track.title} by ${track.artist}` : "Nothing is playing."}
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
          <span className="counter">{formatTime(position)}</span>
          <input

            type="range"
            min={0}
            max={Math.max(duration, 1)}
            step={1000}
            value={Math.min(position, Math.max(duration, 1))}
            disabled={!track || !ready}
            aria-label="Seek"
            aria-valuetext={`${formatTime(position)} of ${formatTime(duration)}`}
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
          <span className="counter">{formatTime(duration)}</span>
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
            aria-label={playing ? "Pause playback" : "Play playback"}
            disabled={!ready}
            onClick={toggle}
          >
            {playing ? "Pause" : "Play"}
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
        </div>
      </section>
  );
}
