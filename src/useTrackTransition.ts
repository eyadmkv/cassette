import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Track } from "./lib/playback";
import { paletteFromArtwork } from "./lib/artwork-color";
import { DEFAULT_PALETTE, LABEL_PAPER, inkOn, type Palette } from "./lib/palette";
import { clampAccentForText, mixColour, mixPalette } from "./lib/oklch";
import { currentTheme, useTheme, type Theme } from "./lib/theme";

type Side = { track: Track | null; palette: Palette; theme: Theme };

const DURATION = 700;
/** What the deck last showed, so coming back to it does not start from blank. */
let remembered: Side = { track: null, palette: DEFAULT_PALETTE, theme: currentTheme() };

const wait = (ms: number) => new Promise<null>((resolve) => window.setTimeout(resolve, ms, null));

/** Writes the palette straight to the deck. No state, so no render for a colour step. */
function paintOn(element: HTMLElement, palette: Palette) {
  const label = LABEL_PAPER[currentTheme()];
  const values = {
    "--color-accent": palette.accent,
    "--color-accent-hover": palette.accentDeep,
    "--color-accent-deep": palette.accentDeep,
    "--lyrics-accent": clampAccentForText(palette.accent, label, inkOn(label)),
    "--color-accent-ondark": palette.onDark,
    "--on-accent": palette.onAccent,
    "--shell-tint": palette.shellTint,
    "--wood": mixColour("#8a4524", palette.accentDeep, 0.22),
  };
  for (const [name, value] of Object.entries(values)) element.style.setProperty(name, value);
}

/** Sample the palette and decode the cover before anything on screen moves. */
async function prepare(url: string): Promise<Palette> {
  const image = new Image();
  image.src = url;
  const ready = Promise.all([paletteFromArtwork(url), image.decode().catch(() => undefined)]);
  const result = await Promise.race([ready, wait(2500)]);
  return result?.[0] ?? DEFAULT_PALETTE;
}

export function useTrackTransition(track: Track | null, surface: RefObject<HTMLElement | null>) {
  const [sides, setSides] = useState<{ current: Side; previous: Side | null }>(() => ({
    current: track ? { ...remembered, track } : remembered,
    previous: null,
  }));
  const painted = useRef(remembered.palette);
  const animation = useRef(0);
  const latest = useRef(track);
  useEffect(() => {
    latest.current = track;
  });
  useEffect(() => () => cancelAnimationFrame(animation.current), []);
  // Before the first paint, so the deck never appears without its colours.
  useLayoutEffect(() => {
    if (surface.current) paintOn(surface.current, painted.current);
  }, [surface]);

  const { theme } = useTheme();
  const id = track?.id;
  const url = track?.artworkUrl;
  useEffect(() => {
    let live = true;
    const change = async () => {
      // Spotify can report no track for a moment between two. Do not blank the label for that.
      if (!id) await wait(500);
      if (!live) return;
      if (remembered.track?.id === id && remembered.track?.artworkUrl === url && remembered.theme === theme) return;
      const next: Side = {
        track: latest.current,
        palette: url ? await prepare(url) : DEFAULT_PALETTE,
        theme,
      };
      if (!live) return;
      remembered = next;
      const show = () => setSides((now) => ({ current: next, previous: now.current }));
      const paint = (value: Palette) => {
        painted.current = value;
        if (surface.current) paintOn(surface.current, value);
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
  }, [id, url, surface, theme]);

  return { current: sides.current.track, previous: sides.previous?.track ?? null };
}
