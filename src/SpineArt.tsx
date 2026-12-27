import { useEffect, useMemo, useState } from "react";
import { DEFAULT_PALETTE } from "./lib/palette";
import { generatedSpineDataUri, sampleCoverPalette } from "./lib/spine-art";

/** A hybrid spine using the cover crop and the same artwork's contrast-safe label palette. */
export function SpineArt({ url, title, artist }: { url?: string; title: string; artist: string }) {
  const [palette, setPalette] = useState(DEFAULT_PALETTE);

  useEffect(() => {
    const controller = new AbortController();
    setPalette(DEFAULT_PALETTE);
    void sampleCoverPalette(url, controller.signal).then((next) => {
      if (!controller.signal.aborted && next) setPalette(next);
    });
    return () => controller.abort();
  }, [url]);

  const src = useMemo(
    () => generatedSpineDataUri(url, title, artist, "A", palette),
    [url, title, artist, palette],
  );
  return <img className="tape-art" src={src} alt="" draggable={false} />;
}
