/**
 * The shell takes its colour from the cover on the label.
 *
 * The cover chooses the deck hue and the spine's label surface. Spine text uses the
 * better of white or black at 4.5:1 contrast; grayscale covers keep their own dark grey.
 * Everything here is arithmetic on sampled pixels, so the choice can be tested without a canvas.
 */
import type { LabelIntensity } from "./shelf-settings";

export type Palette = {
  /** The one accent: the label stripe and the knob's filled arc. */
  accent: string;
  /** The same hue, darker, for the second stripe and for edges. */
  accentDeep: string;
  /** The accent where it is read as words: the same hue, strong enough to lead the lyrics. */
  accentText: string;
  /** A wash of the same hue for the shell, so the case belongs to the cover. */
  shellTint: string;
  /** What reads on top of the accent: white on a dark one, ink on a light one. */
  onAccent: string;
  /** The same hue, moved until it reads on the deck's dark control strip. */
  onDark: string;
  /** Contrast-safe, artwork-derived label surface and text ink for the spine. */
  spineSurface: string;
  spineInk: string;
};

export const DEFAULT_PALETTE: Palette = {
  accent: "#c8321f",
  accentDeep: "#7d1f14",
  accentText: "#a5291a",
  shellTint: "#41464d",
  onAccent: "#ffffff",
  onDark: "#e0604a",
  spineSurface: "#3f3f3f",
  spineInk: "#ffffff",
};

const INK = "#15171a";
const PAPER = "#ffffff";


/** The label paper the accent is printed on, and the floor it has to clear there. */
export const LABEL_PAPER = "#f7f8f8";
export const DECK_STRIP = "#2b2f35";
export const ACCENT_MIN_CONTRAST = 3;
/** The darkest paper text is read on, --color-surface, and the floor for any words. */
export const TEXT_PAPER = "#e9ebec";
/**
 * The paper the words are read on once the room is dark.
 *
 * The sheet is 88% of the dark surface with 12% white mixed in, which lands on #43484c. The ink
 * that leads the words is chosen against this paper in the dark theme, because no single colour
 * clears 5.8:1 on both this and #e9ebec: what reads on one is invisible on the other.
 */
export const TEXT_PAPER_DARK = "#43484c";
export const TEXT_MIN_CONTRAST = 4.5;
/** Sung words sit well above the floor, so the quieter inks have room under them. */
export const SUNG_CONTRAST = 5.8;

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

export type Rgb = [number, number, number];


/** Hue in degrees, saturation and lightness in 0..1. */
export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const spread = max - min;
  if (spread === 0) return [0, 0, lightness];
  const saturation =
    lightness > 0.5 ? spread / (2 - max - min) : spread / (max + min);
  let hue: number;
  if (max === red) hue = ((green - blue) / spread) % 6;
  else if (max === green) hue = (blue - red) / spread + 2;
  else hue = (red - green) / spread + 4;

  hue *= 60;
  if (hue < 0) hue += 360;
  return [hue, saturation, lightness];
}

export function hslToHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.min(1, Math.max(0, saturation));
  const l = Math.min(1, Math.max(0, lightness));
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const second = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
  const match = l - chroma / 2;
  const [r, g, b] =
    h < 60
      ? [chroma, second, 0]
      : h < 120

        ? [second, chroma, 0]
        : h < 180
          ? [0, chroma, second]
          : h < 240
            ? [0, second, chroma]
            : h < 300
              ? [second, 0, chroma]
              : [chroma, 0, second];
  const hex = (value: number) =>
    Math.round((value + match) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** Relative luminance, the way WCAG means it. */

export function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const channel = (index: number) => {
    const part = Number.parseInt(value.slice(index, index + 2), 16) / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** Contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);

}

/**
 * A cover can hand back any hue, including a pale yellow that white text disappears
 * on. The accent stays the cover's colour; what sits on top of it is chosen instead.
 */
export function inkOn(background: string): string {
  return contrast(background, PAPER) >= contrast(background, INK) ? PAPER : INK;
}

/**
 * Keep the cover's hue, but never let it print so faint that it stops being a line.
 * The lightness comes down until the accent clears the floor on the paper it is drawn
 * on, so a pale sleeve gives a deep accent instead of an invisible one.
 */
export function accentOn(

  hex: string,
  background: string,
  floor = ACCENT_MIN_CONTRAST,
  inkFloor = 4.5,
): string {
  const [hue, saturation, start] = rgbToHsl(hexToRgb(hex));
  const fits = (colour: string) =>
    contrast(colour, background) >= floor && contrast(colour, inkOn(colour)) >= inkFloor;
  // On a dark surface the hue has to come up, on a light one it has to go down.
  const step = luminance(background) < 0.35 ? 0.02 : -0.02;
  let lightness = start;
  let candidate = hex;
  for (let guard = 0; guard < 60 && !fits(candidate); guard += 1) {
    const next = lightness + step;
    if (next <= 0.06 || next >= 0.98) break;
    lightness = next;

    candidate = hslToHex(hue, saturation, lightness);
  }
  return candidate;
}

/** Three to one is enough for a band or an outline, not for the words being sung. */
export function accentAsText(accent: string, paper: string = TEXT_PAPER): string {
  return accentOn(accent, paper, SUNG_CONTRAST, 0);
}

/** Grey enough, or light enough, to say nothing about the cover's colour. */
const isColour = (saturation: number, lightness: number): boolean =>
  saturation >= 0.18 && lightness >= 0.08 && lightness <= 0.94;

/**
 * The hue the cover is mostly made of, weighted so a vivid patch beats a large dull
 * one, and averaged around the circle so a hue that straddles 0 degrees does not
 * land on cyan.
 */
export function dominantHue(samples: Rgb[]): { hue: number; saturation: number } | null {
  const buckets = new Map<number, { weight: number; x: number; y: number; saturation: number }>();

  let total = 0;
  for (const sample of samples) {
    const [hue, saturation, lightness] = rgbToHsl(sample);
    if (!isColour(saturation, lightness)) continue;
    const weight = saturation * (1 - Math.abs(lightness - 0.5));
    if (weight <= 0) continue;
    const bucket = Math.floor(hue / 30) * 30;
    const entry = buckets.get(bucket) ?? { weight: 0, x: 0, y: 0, saturation: 0 };
    const radians = (hue * Math.PI) / 180;
    entry.weight += weight;
    entry.x += Math.cos(radians) * weight;
    entry.y += Math.sin(radians) * weight;
    entry.saturation += saturation * weight;
    buckets.set(bucket, entry);
    total += weight;
  }

  if (total <= 0) return null;
  let winner: { weight: number; x: number; y: number; saturation: number } | null = null;
  for (const entry of buckets.values()) {
    if (!winner || entry.weight > winner.weight) winner = entry;
  }
  if (!winner) return null;
  const hue = (Math.atan2(winner.y, winner.x) * 180) / Math.PI;
  return {
    hue: hue < 0 ? hue + 360 : hue,
    saturation: winner.saturation / winner.weight,
  };
}

function spineSurface(samples: Rgb[], dominant: { hue: number; saturation: number } | null): { spineSurface: string; spineInk: string } {
  let sampled: string;
  if (!samples.length) return { spineSurface: "#3f3f3f", spineInk: "#ffffff" };
  if (!dominant) {
    const mean = Math.round(samples.reduce((sum, [r, g, b]) => sum + (r + g + b) / 3, 0) / samples.length);
    const lightness = Math.min(0.38, Math.max(0.12, mean / 255));
    sampled = hslToHex(0, 0, lightness);
  } else {
    let weightedLightness = 0;
    let totalWeight = 0;
    for (const sample of samples) {
      const [hue, saturation, lightness] = rgbToHsl(sample);
      const delta = Math.abs(((hue - dominant.hue + 540) % 360) - 180);
      if (saturation < 0.18 || delta > 30) continue;
      const weight = saturation * (1 - Math.abs(lightness - 0.5));
      weightedLightness += lightness * weight;
      totalWeight += weight;
    }
    // Cap lightness so pale artwork stays a colour rather than turning into beige paper.
    const lightness = totalWeight ? Math.min(0.58, weightedLightness / totalWeight) : 0.4;
    sampled = hslToHex(dominant.hue, Math.max(0.48, dominant.saturation), lightness);
  }

  let candidate = sampled;
  for (let step = 0; step < 80; step += 1) {
    const ink = inkOn(candidate);
    if (contrast(candidate, ink) >= 4.5) return { spineSurface: candidate, spineInk: ink };
    const [hue, saturation, lightness] = rgbToHsl(hexToRgb(candidate));
    const direction = ink === "#ffffff" ? -0.02 : 0.02;
    candidate = hslToHex(hue, saturation, Math.min(0.98, Math.max(0.04, lightness + direction)));
  }
  const ink = inkOn(candidate);
  return { spineSurface: candidate, spineInk: ink };
}

export function labelPaletteForIntensity(palette: Palette, intensity: LabelIntensity): Palette {
  const stepByIntensity: Record<LabelIntensity, { saturation: number; lightness: number }> = {
    low: { saturation: 0.35, lightness: 0.06 },
    medium: { saturation: 0.68, lightness: 0.03 },
    high: { saturation: 1, lightness: 0 },
  };
  const { saturation, lightness: contrastStep } = stepByIntensity[intensity];
  const [hue, sourceSaturation, sourceLightness] = rgbToHsl(hexToRgb(palette.spineSurface));
  const toned = hslToHex(hue, sourceSaturation * saturation, sourceLightness);
  const initialInk = inkOn(toned);
  const direction = initialInk === "#ffffff" ? -1 : 1;
  let [, , currentLightness] = rgbToHsl(hexToRgb(toned));
  currentLightness = Math.max(0.04, Math.min(0.96, currentLightness + direction * contrastStep));
  let surface = hslToHex(hue, sourceSaturation * saturation, currentLightness);
  for (let attempt = 0; attempt < 60 && contrast(surface, initialInk) < 4.5; attempt += 1) {
    currentLightness = Math.max(0.04, Math.min(0.96, currentLightness + direction * 0.01));
    surface = hslToHex(hue, sourceSaturation * saturation, currentLightness);
  }
  const ink = inkOn(surface);
  return { ...palette, spineSurface: surface, spineInk: ink };
}

/** Palette for shell/controls plus a contrast-safe label surface from the same cover samples. */
export function paletteFromSamples(samples: Rgb[]): Palette {
  if (!samples.length) return DEFAULT_PALETTE;
  const dominant = dominantHue(samples);
  const colouredShare = samples.filter((sample) => {
    const [, saturation, lightness] = rgbToHsl(sample);
    return isColour(saturation, lightness);
  }).length / Math.max(1, samples.length);
  // Tiny warm casts on mostly neutral covers are not a usable label colour.
  const labelDominant = colouredShare >= 0.12 ? dominant : null;
  const label = spineSurface(samples, labelDominant);
  if (!dominant) return { ...DEFAULT_PALETTE, ...label };
  const saturation = Math.max(0.42, dominant.saturation);
  const base = hslToHex(dominant.hue, saturation, 0.54);
  const accent = accentOn(base, LABEL_PAPER);
  return {
    accent,
    accentDeep: hslToHex(dominant.hue, saturation, 0.3),
    accentText: accentAsText(accent),
    shellTint: hslToHex(dominant.hue, saturation * 0.85, 0.27),
    onAccent: inkOn(accent),
    onDark: accentOn(base, DECK_STRIP, ACCENT_MIN_CONTRAST, 0),
    ...label,
  };
}

/**
 * The shell a tape is moulded in, taken from its cover.
 *
 * Real cassettes came in black, clear, red, blue and gold, and a shelf of them should read as a
 * box rather than a wall of identical grey. The hue comes from the cover; the lightness is
 * clamped to the band a cassette shell actually lives in, so a pale cover cannot produce a shell
 * the printed label disappears into. The label keeps its own contrast-safe surface and ink, so
 * where the two disagree the label wins.
 */
export function shelfShell(accent: string): string {
  const [hue, saturation] = rgbToHsl(hexToRgb(accent));
  const chroma = Math.max(0.18, Math.min(0.62, saturation));
  return `hsl(${Math.round(hue)} ${Math.round(chroma * 100)}% 34%)`;
}
