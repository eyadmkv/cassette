/** Palette mixing in OKLCH: hue turns the short way round, so midpoints stay coloured. */
import { contrast, hexToRgb, inkOn, type Palette } from "./palette";

type Lch = [number, number, number];

const linear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const channel = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
    .toString(16)
    .padStart(2, "0");
};


export function toLch(hex: string): Lch {
  const [r, g, b] = hexToRgb(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034998 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}

function toHex([L, C, H]: Lch): string {
  const A = C * Math.cos(H);
  const B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;

  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return `#${channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}${channel(
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
  )}${channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)}`;
}

export function mixColour(from: string, to: string, t: number): string {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const a = toLch(from);
  const b = toLch(to);
  // A grey has no hue of its own, so it borrows the other end's.
  const start = a[1] < 0.02 ? b[2] : a[2];
  const end = b[1] < 0.02 ? start : b[2];
  const turn = Math.atan2(Math.sin(end - start), Math.cos(end - start));
  return toHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, start + turn * t]);

}

export function clampAccentForText(accent: string, paper: string, ink: string, floor = 4.5): string {
  if (contrast(accent, paper) >= floor) return accent;
  for (let step = 1; step <= 100; step += 1) {
    const candidate = mixColour(accent, ink, step / 100);
    if (contrast(candidate, paper) >= floor) return candidate;
  }
  return ink;
}

export function mixPalette(from: Palette, to: Palette, t: number): Palette {
  const mix = (key: keyof Palette) => mixColour(from[key], to[key], t);
  const accent = mix("accent");
  return {
    accent,
    accentDeep: mix("accentDeep"),
    shellTint: mix("shellTint"),
    // Ink is never blended: half way between white and black would vanish into the key.
    onAccent: t >= 1 ? to.onAccent : inkOn(accent),
    onDark: mix("onDark"),
    spineSurface: mix("spineSurface"),
    spineInk: inkOn(mix("spineSurface")),
  };
}
