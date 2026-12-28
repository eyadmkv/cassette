import { useEffect, useMemo, useState } from "react";
import { labelPaletteForIntensity, DEFAULT_PALETTE } from "./lib/palette";
import type { LabelIntensity } from "./lib/shelf-settings";
import { sampleCoverPalette } from "./lib/spine-art";

/** A hybrid spine using the cover crop and the same artwork's contrast-safe label palette. */
export function SpineArt({
  url,
  title,
  artist,
  intensity = "medium",
}: { url?: string; title: string; artist: string; intensity?: LabelIntensity }) {
  const [palette, setPalette] = useState(DEFAULT_PALETTE);

  useEffect(() => {
    const controller = new AbortController();
    setPalette(DEFAULT_PALETTE);
    void sampleCoverPalette(url, controller.signal).then((next) => {
      if (!controller.signal.aborted && next) setPalette(next);
    });
    return () => controller.abort();
  }, [url]);

  const selectedPalette = useMemo(() => labelPaletteForIntensity(palette, intensity), [palette, intensity]);
  return (
    <>
      {url
        ? <img className="tape-art" src={url} alt="" draggable={false} />
        : <span className="tape-art" style={{ background: selectedPalette.accentDeep }} />}
      <span
        className="spine-label"
        style={{ "--spine-bg": selectedPalette.spineSurface, color: selectedPalette.spineInk } as React.CSSProperties}
      >
        <span className="spine-title" dir="auto">{title.trim() || "Untitled"}</span>
        <span className="spine-artist" dir="auto">{artist}</span>
        <span className="spine-side">SIDE A</span>
      </span>
    </>
  );
}
