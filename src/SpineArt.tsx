import { useEffect, useMemo, useState } from "react";
import { labelPaletteForIntensity, shelfShell, DEFAULT_PALETTE } from "./lib/palette";
import type { LabelIntensity } from "./lib/shelf-settings";
import { sampleCoverPalette } from "./lib/spine-art";
import { Artwork } from "./Artwork";

/** A hybrid spine using the cover crop and the same artwork's contrast-safe label palette. */
export function SpineArt({
  url,
  title,
  artist,
  intensity = "medium",
  face = "art",
}: {
  url?: string;
  title: string;
  artist: string;
  intensity?: LabelIntensity;
  /** A mixtape has no cover, so its face is the label's paper from edge to edge. */
  face?: "art" | "paper";
}) {
  const [palette, setPalette] = useState(DEFAULT_PALETTE);
  const paper = face === "paper";

  useEffect(() => {
    const controller = new AbortController();
    setPalette(DEFAULT_PALETTE);
    void sampleCoverPalette(url, controller.signal).then((next) => {
      if (!controller.signal.aborted && next) setPalette(next);
    });
    return () => controller.abort();
  }, [url]);

  const selectedPalette = useMemo(() => labelPaletteForIntensity(palette, intensity), [palette, intensity]);
  const shell = useMemo(() => shelfShell(palette.accent), [palette]);
  return (
    <>
      {paper ? null : <span className="tape-shell" style={{ "--shell": shell } as React.CSSProperties} />}
      {paper
        ? null
        : (
          <Artwork
            className="tape-art"
            src={url}
            draggable={false}
            fallback={<span className="tape-art" style={{ background: selectedPalette.accentDeep }} />}
          />
        )}
      <span
        className={paper ? "spine-label is-paper" : "spine-label"}
        style={paper
          ? undefined
          : { "--spine-bg": selectedPalette.spineSurface, color: selectedPalette.spineInk } as React.CSSProperties}
      >
        <span className="spine-title" dir="auto">{title.trim() || "Untitled"}</span>
        <span className="spine-artist" dir="auto">{artist}</span>
        <span className="spine-side">SIDE A</span>
      </span>
    </>
  );
}
