import { useEffect, useState } from "react";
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

export function TopTape({
  count,
  total,
  progress,
  spinning,
  shell = LIKED_SHELL,
  shellDeep = LIKED_SHELL_DEEP,
  title = "Liked songs",
  subtitle,
}: {
  /** How many songs are on the tape as far as the page knows. */
  count: number;
  /** The whole collection, when it is larger than what has loaded. */
  total?: number | null;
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
  const leftRadius = reduced ? 33 : 44 - 22 * wound;
  const rightRadius = reduced ? 33 : 22 + 22 * wound;
  const label = total && total > count ? `${count} of ${total} songs` : `${count} ${count === 1 ? "song" : "songs"}`;

  const spool = (cx: number, radius: number, spin: boolean) => (
    <g>
      <circle cx={cx} cy={86} r={54} className="top-tape-window" />
      <circle cx={cx} cy={86} r={radius} className="top-tape-wound" />
      <g className={`top-tape-hub${spin ? " is-spinning" : ""}`} style={{ transformOrigin: `${cx}px 86px` }}>
        <circle cx={cx} cy={86} r={17} className="top-tape-hub-ring" />
        {Array.from({ length: 6 }, (_, index) => {
          const angle = (index * Math.PI) / 3;
          return (
            <circle
              key={index}
              cx={cx + Math.cos(angle) * 10}
              cy={86 + Math.sin(angle) * 10}
              r={3.4}
              className="top-tape-tooth"
            />
          );
        })}
        <circle cx={cx} cy={86} r={5} className="top-tape-spindle" />
      </g>
    </g>
  );

  return (
    <div className="top-tape" style={{ "--liked-shell": shell, "--liked-shell-deep": shellDeep } as React.CSSProperties}>
      <svg viewBox="0 0 900 260" role="img" aria-label={`${title}, ${subtitle ?? label}${spinning ? ", playing" : ""}`}>
        <defs>
          <linearGradient id="top-shell" x1="0" y1="0" x2="0.15" y2="1">
            <stop offset="0" style={{ stopColor: "var(--liked-shell)" }} />
            <stop offset="1" style={{ stopColor: "var(--liked-shell-deep)" }} />
          </linearGradient>
        </defs>
        <rect x="4" y="4" width="892" height="252" rx="18" className="top-tape-shell" fill="url(#top-shell)" />
        <rect x="16" y="16" width="868" height="228" rx="12" className="top-tape-seam" />

        {spool(186, leftRadius, spinning)}
        {spool(714, rightRadius, spinning)}
        <rect x="300" y="64" width="300" height="44" rx="8" className="top-tape-window" />
        <path d="M258 86 H642" className="top-tape-ribbon" />
        <rect x="404" y="70" width="92" height="32" rx="6" className="top-tape-bridge" />

        <g className="top-tape-screws">
          <circle cx="34" cy="34" r="5" /><circle cx="866" cy="34" r="5" />
          <circle cx="34" cy="226" r="5" /><circle cx="866" cy="226" r="5" />
        </g>

        <rect x="60" y="158" width="780" height="82" rx="6" className="top-tape-label" />
        <text x="82" y="196" className="top-tape-title">{title}</text>
        <text x="82" y="222" className="top-tape-count">{subtitle ?? label}</text>
        {reduced
          ? <text x="818" y="222" textAnchor="end" className="top-tape-side">{readout.toUpperCase()}</text>
          : <text x="818" y="222" textAnchor="end" className="top-tape-side">SIDE A</text>}
      </svg>
    </div>
  );
}
