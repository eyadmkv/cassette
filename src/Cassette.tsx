import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Track } from "./lib/playback";
import { titleFontSize } from "./lib/label-fit";
import { drawableCovers, markFailed } from "./lib/artwork";
import { positionAt } from "./lib/lyrics/clock";
import { HUB_RADIUS, packRadius, reelAngles, extendWind, windLeft, type Wind } from "./lib/tape";

// The cover sits on the label, where a real one does. One art source: the deck's bar
// has no second copy of it.
const COVER = { x: 42, y: 32, size: 144 };
const COLUMN = 202;

/** One hub's moving parts, so the frame loop can turn them without a render. */
type ReelSlot = { pack: SVGCircleElement | null; ring: SVGCircleElement | null; hub: SVGGElement | null };
type ReelSlots = { current: ReelSlot[] };

function slotAt(reels: ReelSlots, index: number): ReelSlot {
  reels.current[index] ??= { pack: null, ring: null, hub: null };
  return reels.current[index]!;
}

function Reel({ x, slot, reels }: { x: number; slot: number; reels: ReelSlots }) {
  return (
    <g transform={`translate(${x} 214)`}>
      <circle ref={(el) => { slotAt(reels, slot).pack = el; }} className="reel-pack" r={HUB_RADIUS} fill="#4a362b" />
      <circle ref={(el) => { slotAt(reels, slot).ring = el; }} className="reel-pack" r={HUB_RADIUS - 2} fill="none" stroke="#6b4f3d" strokeOpacity=".6" />
      {/* The hubs are turned by the deck's frame loop from the position it already reads, so a
          reel is never spinning on a clock of its own. See src/lib/tape.ts. */}
      <g className="hub" ref={(el) => { slotAt(reels, slot).hub = el; }}>
        <circle r="24" fill="#eee6d3" />
        <circle r="14" fill="#232623" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <rect key={a} x="-2.5" y="-15" width="5" height="7" rx="1" fill="#eee6d3" transform={`rotate(${a})`} />
        ))}
        <circle cx="0" cy="-19" r="2" fill="#9b927f" />
      </g>
    </g>
  );
}


function Screw({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="7" fill="#a99c84" />
      <circle r="5" fill="url(#metal)" />
      <path d="M-3 0H3M0-3V3" stroke="#5d5546" strokeWidth="1.4" strokeLinecap="round" />
    </g>
  );
}

export function Cassette({
  track,
  previous,
  progress,
  duration,
  anchor,
  wind,
  playing,
  volume,
  sungLine,
  onOpenLyrics,
  plainLyrics,
}: {
  track: Track | null;
  previous?: Track | null;
  progress: number;
  /** The record's length, so the reels can read the position's clock against it. */
  duration?: number;
  /** Where the position was measured and how fast it moves: the clock the position bar reads. */
  anchor?: { positionMs: number; atMs: number; speed: number } | null;
  /** The step the transport just took, so the tape winds to the new track instead of cutting. */
  wind?: { direction: 1 | -1; seq: number; at: number } | null;
  playing: boolean;
  volume?: React.ReactNode;
  /** The line being sung, printed on the label under the artist, where a note would be written. */
  sungLine?: string | null;
  /** Open the sheet. Given, the sung line on the label is the way in to the words. */
  onOpenLyrics?: () => void;
  /** The sheet has words but no timing: the label says so rather than looking broken. */
  plainLyrics?: boolean;
}) {
  const title = track?.title ?? "Nothing playing";
  const artist = track?.artist ?? "Blank tape";
  // The last cover stays underneath while the new one fades in over it: no dip to paper.
  const covers = [...new Set([previous?.artworkUrl, track?.artworkUrl])];
  // A cover whose URL fails to load is no cover: the window goes away and the words take the room,
  // exactly as they do for a tape that never had a picture.
  const [failedCovers, setFailedCovers] = useState<string[]>([]);
  const drawable = drawableCovers(covers, failedCovers, track?.artworkUrl);
  const hasCover = drawable.length > 0;
  const sides = previous && previous.id !== track?.id ? [previous, track] : [track];

  const reels = useRef<ReelSlot[]>([]);
  /** What the frame loop reads. Written every render, so the loop never needs a render of its own. */
  const reading = useRef({ progress, duration: duration ?? 0, anchor: anchor ?? null, playing });
  reading.current = { progress, duration: duration ?? 0, anchor: anchor ?? null, playing };
  const windRun = useRef<Wind | null>(null);

  /**
   * Where the tape is this frame.
   *
   * The deck works the position out of the anchor the position bar already reads, rather than
   * keeping a clock beside it: one clock, so the reels and the bar cannot disagree, and a tape
   * whose position has stopped does not go on turning.
   */
  const live = () => {
    const { progress: resting, duration: length, anchor: clock, playing: moving } = reading.current;
    if (!clock || !moving || length <= 0) return resting;
    return Math.min(positionAt(clock, Date.now(), length) / length, 1);
  };

  /** Draw the hubs and their packs at a position. Writes attributes: no state, no render. */
  const paint = (at: number, position: number) => {
    const run = windRun.current;
    const offset = run ? windLeft(run.from, at - run.startedAt, run.duration) : 0;
    if (run && at - run.startedAt >= run.duration) windRun.current = null;
    const { supply, takeUp } = reelAngles(position);
    const angles = [supply + offset, takeUp + offset];
    const shares = [1 - position, position];
    reels.current.forEach((slot, index) => {
      if (!slot) return;
      const which = index % 2;
      const pack = packRadius(shares[which]!);
      slot.pack?.setAttribute("r", pack.toFixed(2));
      slot.ring?.setAttribute("r", (pack - 2).toFixed(2));
      const degrees = ((angles[which]! * 180) / Math.PI) % 360;
      slot.hub?.setAttribute("transform", `rotate(${degrees.toFixed(2)})`);
    });
  };

  /**
   * One frame loop for the whole tape, and it stops itself for a reader who asked for less
   * motion: the tape is then drawn where the position puts it and does not wind to get there.
   */
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let reduced = query?.matches ?? false;
    let frame = 0;
    const step = () => {
      paint(Date.now(), live());
      frame = requestAnimationFrame(step);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (reduced) paint(Date.now(), live());
      else frame = requestAnimationFrame(step);
    };
    start();
    const changed = () => {
      reduced = query?.matches ?? false;
      start();
    };
    query?.addEventListener?.("change", changed);
    return () => {
      cancelAnimationFrame(frame);
      query?.removeEventListener?.("change", changed);
    };
    // The loop reads `reading`, a ref, so it has no dependencies to list.
  }, []);

  // With motion off there is no loop to redraw the tape, so a position change redraws it here.
  useLayoutEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) paint(Date.now(), live());
    // A redraw, not a state change: it runs when the position moves, not when paint changes.
  }, [progress, anchor, playing]);

  /**
   * A step in the transport winds the tape to where it now is instead of cutting to it.
   *
   * The wind is an offset on top of the resting angle that always decays to nothing, so the
   * tape's resting place is always the position's: a run of presses leaves it in the right
   * place and in no queue, and an animation can never leave it somewhere else.
   */
  const seen = useRef({ track: track?.id, seq: wind?.seq ?? 0, pressedAt: 0 });
  useEffect(() => {
    const id = track?.id;
    const seq = wind?.seq ?? 0;
    const pressed = seen.current.seq !== seq;
    // A press winds the tape, and the track that arrives a moment later is that same step: the
    // engine answers after the press, and two winds for one press would be twice the turn.
    const arrived = seen.current.track !== id && Date.now() - seen.current.pressedAt > 500;
    seen.current = { track: id, seq, pressedAt: pressed ? Date.now() : seen.current.pressedAt };
    if (!pressed && !arrived) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      windRun.current = null;
      return;
    }
    // A press says which way it went; a track that changes on its own went forward.
    const direction: 1 | -1 = wind && Date.now() - wind.at < 800 ? wind.direction : 1;
    windRun.current = extendWind(windRun.current, direction, Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a step, not a render.
  }, [track?.id, wind?.seq]);

  return (
    <svg className={playing ? "cassette playing" : "cassette"} viewBox="0 0 600 382" role="img" aria-label={`Cassette label: ${title}, ${artist}`}>
        <defs>
          <linearGradient id="shell" x1="0" y1="0" x2=".25" y2="1">
            <stop offset="0" style={{ stopColor: "var(--shell-tint)" }} />
            <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--shell-tint) 55%, #000)" }} />

          </linearGradient>
          <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f1f3f4" />
            <stop offset="1" stopColor="#7b828a" />
          </linearGradient>
          <clipPath id="window"><rect x="150" y="182" width="300" height="64" rx="32" /></clipPath>
          <clipPath id="cover"><rect x={COVER.x} y={COVER.y} width={COVER.size} height={COVER.size} rx="3" /></clipPath>
        </defs>

        <rect x="4" y="8" width="592" height="368" rx="18" fill="#0e1012" />
        <rect x="4" y="4" width="592" height="366" rx="18" fill="url(#shell)" stroke="#0e1012" />
        <rect x="10" y="10" width="580" height="354" rx="13" fill="none" stroke="#ffffff" strokeOpacity=".16" />

        <rect x="34" y="28" width="532" height="250" rx="8" fill="#f7f8f8" />

        {/* No cover means no cover window at all: an empty square reads as a broken image,
            and a tape whose label has no picture on it is a different thing from a hole. */}
        <g clipPath="url(#cover)" style={{ display: hasCover ? undefined : "none" }}>

          <rect x={COVER.x} y={COVER.y} width={COVER.size} height={COVER.size} fill="#d3d7da" />
          {drawable.map((url) => (
            <image
              key={url}
              className={url === track?.artworkUrl ? "cover-in" : undefined}
              href={url}
              x={COVER.x}
              y={COVER.y}
              width={COVER.size}
              height={COVER.size}
              preserveAspectRatio="xMidYMid slice"
              onError={() => setFailedCovers((list) => markFailed(list, url))}
            />
          ))}
        </g>
        {hasCover && (
          <rect
            x={COVER.x}
            y={COVER.y}
            width={COVER.size}
            height={COVER.size}
            rx="3"
            fill="none"
            stroke="#0e1012"
            strokeOpacity=".35"
          />
        )}

        <text className="deck-print" x={COLUMN} y="52">A</text>
        <text className="deck-print" x="538" y="52" textAnchor="end">C-90 · TYPE I</text>

        <foreignObject x={hasCover ? COLUMN : 52} y="58" width={hasCover ? 344 : 500} height="113">
          <div className="label-stack">
            {sides.map((side, index) => {
              const name = side?.title ?? "Nothing playing";
              const by = side?.artist ?? "Blank tape";
              const leaving = index < sides.length - 1;
              return (
                <div
                  className={leaving ? "label-text is-leaving" : "label-text"}
                  aria-hidden={leaving || undefined}
                  key={side?.id ?? "blank"}
                >
                  <strong style={{ fontSize: titleFontSize(name) }}>{name}</strong>
                  <span>{by}</span>
                  {!leaving && sungLine ? (
                    onOpenLyrics ? (
                      // The line on the label is the way into the sheet: it is already the thing a
                      // person is looking at, and hunting for a key to read the rest of it is work
                      // the surface can do for them.
                      <button
                        type="button"
                        className="label-line label-line-open"
                        dir="auto"
                        title="Open the lyrics"
                        onClick={onOpenLyrics}
                      >
                        {sungLine}
                      </button>
                    ) : (
                      <span className="label-line" dir="auto">{sungLine}</span>
                    )
                  ) : null}
                  {!leaving && !sungLine && plainLyrics ? <span className="label-line is-plain">words only</span> : null}
                  {/* The album stays on the label: it is what the tape is, while the sung line is
                      only what is happening now. Both fit because the album holds the bottom line
                      and the sung line takes the one above it. */}
                  {side?.album && side.album !== name && <em>{side.album}</em>}
                </div>
              );
            })}
          </div>
        </foreignObject>

        {/* The window is cut into a printed band that runs the width of the label. */}
        <rect x="34" y="184" width="532" height="60" style={{ fill: "var(--color-accent-deep)" }} />
        <rect x="34" y="252" width="532" height="5" style={{ fill: "var(--color-accent)" }} />
        <rect x="145" y="177" width="310" height="74" rx="37" style={{ fill: "var(--color-accent-deep)" }} stroke="#f7f8f8" strokeWidth="3" />
        <g clipPath="url(#window)">
          <rect x="150" y="182" width="300" height="64" fill="#292c29" />
          <Reel x={200} slot={0} reels={reels} />
          <Reel x={400} slot={1} reels={reels} />
          <path d="M278 196v12M289 200v8M300 196v12M311 200v8M322 196v12" stroke="#d2c6af" strokeOpacity=".7" />
          <path d="M150 182H450L424 246H396Z" fill="#fff" opacity=".06" />
        </g>
        <rect x="150" y="182" width="300" height="64" rx="32" fill="none" stroke="#171917" strokeWidth="3" />


        <path d="M128 370L150 298Q153 290 162 290H438Q447 290 450 298L472 370Z" style={{ fill: "color-mix(in srgb, var(--shell-tint) 45%, #1c1f23)" }} stroke="#0e1012" />
        <path d="M166 344H434" stroke="#4a362b" strokeWidth="3" />
        {[[186, 9], [226, 6], [374, 6]].map(([x, r]) => <circle key={x} cx={x} cy="332" r={r} fill="#0e1012" stroke="#737a82" />)}
        <rect x="264" y="342" width="72" height="26" rx="3" fill="#292c29" />
        <rect x="283" y="347" width="34" height="14" rx="2" fill="url(#metal)" />

        {/* The volume wheel sits on the control strip as one of its round controls. */}
        <g transform="translate(394 312)">{volume}</g>
        <text className="deck-print-light" x="414" y="359" textAnchor="middle">VOL</text>

        <Screw x={21} y={21} /><Screw x={579} y={21} /><Screw x={21} y={353} /><Screw x={579} y={353} /><Screw x={300} y={308} />
    </svg>
  );
}
