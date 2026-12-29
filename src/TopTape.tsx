import { useEffect, useState } from "react";
import { tapeCountLabel } from "./lib/tape-count";
import "./tape-top.css";

/**
 * A cassette seen from the top, as the head of the Liked songs page.
 *
 * The same object as the deck's tape, from a different side: shell, seam, four screws, the two
 * spool windows with their hubs, and the tape window between them. The spools are the page's
 * only instrument: the left one gives up tape and the right takes it as the list is read, and
 * they turn only while a liked song is actually playing.
 *
 * Liked songs has no cover to take a colour from, so its shell is fixed rather than derived:
 * gold, the one real cassette colour that reads as kept rather than manufactured, and the one
 * hue no cover palette can produce on its own.
 */
export const LIKED_SHELL = "#c9a03c";
export const LIKED_SHELL_DEEP = "#8a6a1f";

/**
 * The tape's own measurements, in the drawing's units.
 *
 * The box is 2.6 to 1, which is the object: a cassette is a little over two and a half times as
 * wide as it is deep, and the wide strips the earlier renders used were not a cassette seen from
 * above but a tape-shaped banner. Everything else is placed from these, so the shell, the label
 * and the spools stay in the same relation at any size.
 */
const W = 520;
const H = 200;
const SPOOL_Y = 96;
/** The round window a spool shows through. */
const WINDOW = 30;
/** The hub inside it, with the six spindle teeth. */
const HUB = 10;

export function TopTape({
  count,
  total,
  more = false,
  progress,
  spinning,
  shell = LIKED_SHELL,
  shellDeep = LIKED_SHELL_DEEP,
  title = "Liked songs",
  subtitle,
}: {
  /** How many songs are on the tape as far as the page knows. */
  count: number;
  /** The whole collection, when Spotify sent a size for it. */
  total?: number | null;
  /** Whether the collection has more rows than have loaded, so a partial list can say so. */
  more?: boolean;
  /** How far down the list the reader is, 0 at the top and 1 at the end. */
  progress: number;
  /** True only while a song from this collection is playing. */
  spinning: boolean;
  /**
   * The two ends of the shell's gradient. They belong together: passing one and leaving the other
   * at the collection's gold gives a tape that runs from a cover's colour into gold, which reads
   * as two tapes stacked rather than one record.
   */
  shell?: string;
  shellDeep?: string;
  /** What the label is a label for. The collection, until a record is standing for it. */
  title?: string;
  /** The line under the title. Defaults to the count. */
  subtitle?: string;
}) {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setReduced(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);

  const wound = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  // With motion turned down the spools stay neutral and the position is written out instead,
  // so nothing is lost by turning the winding off.
  const readout = `${Math.round(wound * 100)}% read`;
  // The left spool is full at the top of the list and empty at the end; the right one the
  // other way round. That is the whole of the motion, and it is tied to reading, not a timer.
  const leftRadius = reduced ? 17 : 25 - 16 * wound;
  const rightRadius = reduced ? 17 : 9 + 16 * wound;
  const label = tapeCountLabel(count, total, more);

  const spool = (cx: number, radius: number, spin: boolean) => (
    <g>
      <circle cx={cx} cy={SPOOL_Y} r={WINDOW} className="top-tape-window" />
      <circle cx={cx} cy={SPOOL_Y} r={radius} className="top-tape-wound" />
      <g className={`top-tape-hub${spin ? " is-spinning" : ""}`} style={{ transformOrigin: `${cx}px ${SPOOL_Y}px` }}>
        <circle cx={cx} cy={SPOOL_Y} r={HUB} className="top-tape-hub-ring" />
        {Array.from({ length: 6 }, (_, index) => {
          const angle = (index * Math.PI) / 3;
          return (
            <circle
              key={index}
              cx={cx + Math.cos(angle) * (HUB - 4)}
              cy={SPOOL_Y + Math.sin(angle) * (HUB - 4)}
              r={2.6}
              className="top-tape-tooth"
            />
          );
        })}
        <circle cx={cx} cy={SPOOL_Y} r={3.6} className="top-tape-spindle" />
      </g>
    </g>
  );

  return (
    <div className="top-tape" style={{ "--liked-shell": shell, "--liked-shell-deep": shellDeep } as React.CSSProperties}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, ${subtitle ?? label}${spinning ? ", playing" : ""}`}>
        <defs>
          <linearGradient id="top-shell" x1="0" y1="0" x2="0.15" y2="1">
            <stop offset="0" style={{ stopColor: "var(--liked-shell)" }} />
            <stop offset="1" style={{ stopColor: "var(--liked-shell-deep)" }} />
          </linearGradient>
        </defs>
        {/* The shell, in the theme's colour: the one part of this drawing that is not ours to
            choose, so it is painted from the custom properties the theme chain already sets. */}
        <rect x="3" y="3" width={W - 6} height={H - 6} rx="14" className="top-tape-shell" fill="url(#top-shell)" />
        <rect x="11" y="11" width={W - 22} height={H - 22} rx="9" className="top-tape-seam" />

        <g className="top-tape-screws">
          <circle cx="22" cy="22" r="4.5" /><circle cx={W - 22} cy="22" r="4.5" />
          <circle cx="22" cy={H - 22} r="4.5" /><circle cx={W - 22} cy={H - 22} r="4.5" />
        </g>

        {/* The paper label across the top of the shell, where the writing goes on a real one. */}
        <rect x="26" y="18" width={W - 52} height="124" rx="5" className="top-tape-label" />
        <text x="42" y="44" className="top-tape-title">{title}</text>
        <text x="42" y="62" className="top-tape-count">{subtitle ?? label}</text>
        {reduced
          ? <text x={W - 42} y="62" textAnchor="end" className="top-tape-side">{readout.toUpperCase()}</text>
          : <text x={W - 42} y="62" textAnchor="end" className="top-tape-side">SIDE A</text>}

        {spool(152, leftRadius, spinning)}
        {spool(368, rightRadius, spinning)}

        {/* The counter window between the spools, with the scale printed under it. */}
        <rect x="240" y="82" width="40" height="22" rx="4" className="top-tape-counter" />
        <path d="M242 93 H278" className="top-tape-scale" />
        {[0, 1, 2, 3, 4].map((index) => (
          <path key={index} d={`M${242 + index * 9} 112 v${index % 2 ? 3 : 5}`} className="top-tape-tick" />
        ))}
        <text x="240" y="128" className="top-tape-scale-text">100</text>
        <text x="260" y="128" textAnchor="middle" className="top-tape-scale-text">50</text>
        <text x="280" y="128" textAnchor="end" className="top-tape-scale-text">0</text>

        {/* The trapezoid along the bottom edge: the opening the tape path shows through, with the
            tape itself running across it and a pocket either side for the capstan. */}
        <path d="M132 188 L162 158 H358 L388 188 Z" className="top-tape-notch" />
        <path d="M164 168 H356" className="top-tape-ribbon" />
        <circle cx="104" cy="172" r="8" className="top-tape-pocket" />
        <circle cx={W - 104} cy="172" r="8" className="top-tape-pocket" />
      </svg>
    </div>
  );
}
