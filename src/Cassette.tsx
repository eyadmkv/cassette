import { useEffect, useRef, useState } from "react";
import type { Track } from "./lib/playback";
import { titleFontSize } from "./lib/label-fit";
import { drawableCovers, markFailed } from "./lib/artwork";

const HUB = 30;
const FULL = 74;
// Tape area is proportional to time, so the radius follows a square root.
const radius = (share: number) => Math.sqrt(HUB * HUB + share * (FULL * FULL - HUB * HUB));

// The cover sits on the label, where a real one does. One art source: the deck's bar
// has no second copy of it.
const COVER = { x: 42, y: 32, size: 144 };
const COLUMN = 202;

function Reel({ x, share, period }: { x: number; share: number; period: number }) {
  const r = radius(share);
  const hub = useRef<SVGGElement>(null);
  // Changing the rate keeps the angle. Changing the duration would make the reel jump.
  useEffect(() => {
    hub.current?.getAnimations?.()[0]?.updatePlaybackRate(2.2 / period);
  }, [period]);

  return (
    <g transform={`translate(${x} 214)`}>
      <circle className="reel-pack" r={r} fill="#4a362b" />
      <circle className="reel-pack" r={r - 2} fill="none" stroke="#6b4f3d" strokeOpacity=".6" />
      {/* The take-up reel turns faster as it fills, so each hub gets its own period. */}
      <g className="hub" ref={hub}>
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
  playing,
  volume,
  sungLine,
  onOpenLyrics,
  plainLyrics,
}: {
  track: Track | null;
  previous?: Track | null;
  progress: number;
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
        <Reel x={200} share={1 - progress} period={2.9 - progress * 1.2} />
        <Reel x={400} share={progress} period={2.9 - (1 - progress) * 1.2} />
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
