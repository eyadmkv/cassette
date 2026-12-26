import type { Track } from "./lib/playback";

const HUB = 30;
const FULL = 74;
// Tape area is proportional to time, so the radius follows a square root.
const radius = (share: number) => Math.sqrt(HUB * HUB + share * (FULL * FULL - HUB * HUB));

function Reel({ x, share, period }: { x: number; share: number; period: number }) {
  const r = radius(share);
  return (
    <g transform={`translate(${x} 214)`}>
      <circle r={r} fill="#4a362b" />
      <circle r={r - 2} fill="none" stroke="#6b4f3d" strokeOpacity=".6" />
      {/* The take-up reel turns faster as it fills, so each hub gets its own period. */}
      <g className="hub" style={{ animationDuration: `${period}s` }}>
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

export function Cassette({ track, progress, playing }: { track: Track | null; progress: number; playing: boolean }) {
  const title = track?.title ?? "Nothing playing";
  const artist = track?.artist ?? "Blank tape";
  return (
    <svg className={playing ? "cassette playing" : "cassette"} viewBox="0 0 600 382" role="img" aria-label={`Cassette label: ${title}, ${artist}`}>
      <defs>
        <linearGradient id="shell" x1="0" y1="0" x2=".25" y2="1">
          <stop offset="0" stopColor="#41464d" />
          <stop offset="1" stopColor="#1c1f23" />
        </linearGradient>
        <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f1f3f4" />
          <stop offset="1" stopColor="#7b828a" />
        </linearGradient>
        <clipPath id="window"><rect x="150" y="182" width="300" height="64" rx="32" /></clipPath>
      </defs>

      <rect x="4" y="8" width="592" height="368" rx="18" fill="#0e1012" />
      <rect x="4" y="4" width="592" height="366" rx="18" fill="url(#shell)" stroke="#0e1012" />
      <rect x="10" y="10" width="580" height="354" rx="13" fill="none" stroke="#ffffff" strokeOpacity=".16" />

      <rect x="34" y="28" width="532" height="250" rx="8" fill="#f7f8f8" />
      <path d="M34 156H566V170H34Z" fill="#c8321f" />
      <path d="M34 174H566V178H34Z" fill="#1d49b8" />
      <path d="M62 112H538M62 142H538" stroke="#c5c9cc" />
      <text className="deck-print" x="62" y="50">A</text>
      <text className="deck-print" x="538" y="50" textAnchor="end">C-90 · TYPE I</text>

      <foreignObject x="62" y="56" width="476" height="92">
        <div className="label-text" key={track?.id ?? "blank"}>
          <strong title={title}>{title}</strong>
          <span>{artist}</span>
        </div>
      </foreignObject>

      <rect x="146" y="178" width="308" height="72" rx="36" fill="#d5d8da" />
      <g clipPath="url(#window)">
        <rect x="150" y="182" width="300" height="64" fill="#292c29" />
        <Reel x={200} share={1 - progress} period={2.9 - progress * 1.2} />
        <Reel x={400} share={progress} period={2.9 - (1 - progress) * 1.2} />
        <path d="M278 196v12M289 200v8M300 196v12M311 200v8M322 196v12" stroke="#d2c6af" strokeOpacity=".7" />
        <path d="M150 182H450L424 246H396Z" fill="#fff" opacity=".06" />
      </g>
      <rect x="150" y="182" width="300" height="64" rx="32" fill="none" stroke="#171917" strokeWidth="3" />

      <path d="M128 370L150 298Q153 290 162 290H438Q447 290 450 298L472 370Z" fill="#2b2f35" stroke="#0e1012" />
      <path d="M166 344H434" stroke="#4a362b" strokeWidth="3" />
      {[[186, 9], [226, 6], [374, 6], [414, 9]].map(([x, r]) => <circle key={x} cx={x} cy="332" r={r} fill="#0e1012" stroke="#737a82" />)}
      <rect x="264" y="342" width="72" height="26" rx="3" fill="#292c29" />
      <rect x="283" y="347" width="34" height="14" rx="2" fill="url(#metal)" />

      <Screw x={21} y={21} /><Screw x={579} y={21} /><Screw x={21} y={353} /><Screw x={579} y={353} /><Screw x={300} y={308} />
    </svg>
  );
}
