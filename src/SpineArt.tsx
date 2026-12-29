import { useEffect, useMemo, useState } from "react";
import { labelPaletteForIntensity, shelfShell, DEFAULT_PALETTE } from "./lib/palette";
import type { LabelIntensity } from "./lib/shelf-settings";
import { sampleCoverPalette } from "./lib/spine-art";
import { Artwork } from "./Artwork";

/**
 * A hybrid spine using the cover crop and the same artwork's contrast-safe label palette.
 *
 * A local item is the same object made differently: an undyed case, an insert cut by hand that
 * stops 6px short of the top edge, a paper sticker rather than factory print. That 6px of bare
 * case is the lip, and it is the only thing on the shelf that tells a home recording from a
 * manufactured tape, so it has to survive every face this draws.
 */
export function SpineArt({
  url,
  title,
  artist,
  intensity = "medium",
  face = "art",
  source = "spotify",
  side = "SIDE A",
  written = false,
}: {
  url?: string;
  title: string;
  artist: string;
  intensity?: LabelIntensity;
  /**
   * `art` is a printed J-card over a cover, `paper` is a mixtape's card from edge to edge, and
   * `blank` is a cassette in a case with no insert printed: the case still shows.
   */
  face?: "art" | "paper" | "blank";
  /** A local item is undyed and its insert is cut by hand, so its case shows a bare lip. */
  source?: "spotify" | "local";
  /**
   * The label's third line. Defaults to the factory print; `null` drops the line and leaves the
   * two above it sitting as a pair, which is what a single local file has to say.
   */
  side?: string | null;
  /** A name the person wrote rather than a title a plant printed: set at 600, not 800. */
  written?: boolean;
}) {
  const [palette, setPalette] = useState(DEFAULT_PALETTE);
  const local = source === "local";
  const paper = face === "paper";
  const blank = face === "blank";
  // A mixtape is a card and has no case; everything else is a cassette in one.
  const showsShell = !paper;
  const showsArt = !paper && !blank;

  useEffect(() => {
    const controller = new AbortController();
    setPalette(DEFAULT_PALETTE);
    if (!showsArt) return () => controller.abort();
    void sampleCoverPalette(url, controller.signal).then((next) => {
      if (!controller.signal.aborted && next) setPalette(next);
    });
    return () => controller.abort();
  }, [url, showsArt]);

  const selectedPalette = useMemo(() => labelPaletteForIntensity(palette, intensity), [palette, intensity]);
  const shell = useMemo(() => shelfShell(palette.accent), [palette]);
  // The undyed case is grey plastic, not a colour taken from a cover there is not one of.
  const shellStyle = (local ? { "--shell": "var(--color-surface-inset)" } : { "--shell": shell }) as React.CSSProperties;
  const labelClass = paper || blank ? "spine-label is-paper" : "spine-label";
  // A local label is printed stock: its ink comes from the object tokens, never from a panel.
  const labelStyle = paper || blank || local
    ? undefined
    : ({ "--spine-bg": selectedPalette.spineSurface, color: selectedPalette.spineInk } as React.CSSProperties);
  return (
    <>
      {showsShell ? <span className="tape-shell" style={shellStyle} /> : null}
      {showsArt ? (
        <Artwork
          className="tape-art"
          src={url}
          draggable={false}
          fallback={<span className="tape-art" style={{ background: selectedPalette.accentDeep }} />}
        />
      ) : null}
      <span className={labelClass} style={labelStyle}>
        <span className={written ? "spine-title is-written" : "spine-title"} dir="auto">{title.trim() || "Untitled"}</span>
        <span className="spine-artist" dir="auto">{artist}</span>
        {side === null ? null : <span className="spine-side">{side}</span>}
      </span>
    </>
  );
}
