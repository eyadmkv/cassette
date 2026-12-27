import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Track } from "./lib/playback";
import { paletteFromArtwork } from "./lib/artwork-color";
import { DEFAULT_PALETTE, type Palette } from "./lib/palette";
import { mixPalette } from "./lib/oklch";

type Side = { track: Track | null; palette: Palette };

const DURATION = 700;
/** What the deck last showed, so coming back to it does not start from blank. */
let remembered: Side = { track: null, palette: DEFAULT_PALETTE };

const wait = (ms: number) => new Promise<null>((resolve) => window.setTimeout(resolve, ms, null));

/** Sample the palette and decode the cover before anything on screen moves. */

async function prepare(url: string): Promise<Palette> {
  const image = new Image();
  image.src = url;
  const ready = Promise.all([paletteFromArtwork(url), image.decode().catch(() => undefined)]);
  const result = await Promise.race([ready, wait(2500)]);
  return result?.[0] ?? DEFAULT_PALETTE;
}

export function useTrackTransition(track: Track | null) {
  const [sides, setSides] = useState<{ current: Side; previous: Side | null }>(() => ({
    current: track ? { track, palette: remembered.palette } : remembered,
    previous: null,
  }));
  const [palette, setPalette] = useState(remembered.palette);
  const painted = useRef(remembered.palette);
  const animation = useRef(0);

  const latest = useRef(track);
  useEffect(() => {
    latest.current = track;
  });
  useEffect(() => () => cancelAnimationFrame(animation.current), []);

  const id = track?.id;
  const url = track?.artworkUrl;
  useEffect(() => {
    let live = true;
    const change = async () => {
      // Spotify can report no track for a moment between two. Do not blank the label for that.
      if (!id) await wait(500);
      if (!live) return;
      if (remembered.track?.id === id && remembered.track?.artworkUrl === url) return;
      const next: Side = {

        track: latest.current,
        palette: url ? await prepare(url) : DEFAULT_PALETTE,
      };
      if (!live) return;
      remembered = next;
      const show = () => setSides((now) => ({ current: next, previous: now.current }));
      const paint = (value: Palette) => {
        painted.current = value;
        setPalette(value);
      };
      cancelAnimationFrame(animation.current);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        // A plain cross-fade of the whole change, with no colour steps in between.
        const swap = () =>
          flushSync(() => {
            show();

            paint(next.palette);
          });
        if (document.startViewTransition) document.startViewTransition(swap);
        else swap();
        return;
      }
      show();
      const from = painted.current;
      let started: number | undefined;
      const step = (now: number) => {
        started ??= now;
        const t = Math.min(1, (now - started) / DURATION);
        paint(mixPalette(from, next.palette, t * t * (3 - 2 * t)));
        if (t < 1) animation.current = requestAnimationFrame(step);
      };
      animation.current = requestAnimationFrame(step);

    };
    void change();
    return () => {
      live = false;
    };
  }, [id, url]);

  return { current: sides.current.track, previous: sides.previous?.track ?? null, palette };
}
