import { describe, expect, it } from "vitest";
import {
  ACCENT_MIN_CONTRAST,
  accentOn,
  contrast,
  DEFAULT_PALETTE,
  dominantHue,
  hslToHex,
  inkOn,
  DECK_STRIP,
  LABEL_PAPER,
  paletteFromSamples,
  rgbToHsl,
  type Rgb,
} from "./palette";

const hexToRgb = (hex: string): Rgb => {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
};

const many = (rgb: Rgb, count: number): Rgb[] => Array.from({ length: count }, () => rgb);

describe("reading a colour", () => {
  it("puts red at zero degrees, green at 120 and blue at 240", () => {
    expect(rgbToHsl([255, 0, 0])[0]).toBeCloseTo(0);
    expect(rgbToHsl([0, 255, 0])[0]).toBeCloseTo(120);
    expect(rgbToHsl([0, 0, 255])[0]).toBeCloseTo(240);
  });

  it("has no hue for a grey", () => {
    expect(rgbToHsl([128, 128, 128])[1]).toBe(0);
  });

  it("writes six-digit hex", () => {
    expect(hslToHex(0, 0.7, 0.5)).toMatch(/^#[0-9a-f]{6}$/);
    expect(hslToHex(0, 0.7, 0.5)).toBe("#d92626");
  });
});

describe("the text ink never comes from the cover", () => {
  // These are the two pairs the interface actually draws. Both are fixed tokens, so
  // the same line measures the same on every cover.
  const pairs: [string, string, string, number][] = [
    ["label title on label paper", "#15171a", LABEL_PAPER, 4.5],
    ["bar title on the deck background", "#3d434a", "#c5c9cc", 4.5],
    ["label artist on label paper", "#3d434a", LABEL_PAPER, 4.5],
  ];

  it("clears body-text contrast on its own background", () => {
    for (const [, ink, paper, floor] of pairs) {
      expect(contrast(ink, paper)).toBeGreaterThanOrEqual(floor);
    }
  });
});

describe("the accent floor", () => {
  it("darkens a pale hue until it prints", () => {
    const pale = hslToHex(52, 0.8, 0.72);
    expect(contrast(pale, LABEL_PAPER)).toBeLessThan(ACCENT_MIN_CONTRAST);
    const floored = accentOn(pale, LABEL_PAPER);
    expect(contrast(floored, LABEL_PAPER)).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
  });

  it("leaves a colour that already prints alone", () => {
    const deep = hslToHex(210, 0.8, 0.34);
    expect(accentOn(deep, LABEL_PAPER)).toBe(deep);
  });

  it("holds for every hue a cover can hand back", () => {
    for (let hue = 0; hue < 360; hue += 15) {
      const accent = accentOn(hslToHex(hue, 0.85, 0.62), LABEL_PAPER);
      expect(contrast(accent, LABEL_PAPER)).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
      expect(contrast(accent, inkOn(accent))).toBeGreaterThanOrEqual(4.5);
      const onDark = accentOn(hslToHex(hue, 0.85, 0.62), DECK_STRIP, ACCENT_MIN_CONTRAST, 0);
      expect(contrast(onDark, DECK_STRIP)).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
    }
  });

  it("gives a pale sleeve an accent that is visible", () => {
    const pale = paletteFromSamples(many([245, 224, 74], 60));
    expect(contrast(pale.accent, LABEL_PAPER)).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
  });
});

describe("a palette from a cover", () => {
  it("finds the hue the cover is mostly made of", () => {
    const dominant = dominantHue([...many([30, 90, 200], 80), ...many([220, 40, 40], 20)]);
    expect(dominant?.hue).toBeGreaterThan(200);
    expect(dominant?.hue).toBeLessThan(230);
  });

  it("ignores the greys in a photograph", () => {
    const dominant = dominantHue([...many([128, 128, 128], 200), ...many([200, 160, 40], 10)]);
    expect(dominant?.hue).toBeGreaterThan(30);
    expect(dominant?.hue).toBeLessThan(60);
  });

  it("keeps the default deck when the cover has no colour", () => {
    expect(paletteFromSamples(many([128, 128, 128], 50))).toEqual(DEFAULT_PALETTE);
    expect(paletteFromSamples([])).toEqual(DEFAULT_PALETTE);
  });

  it("gives the accent the cover's hue and a darker tone of it", () => {
    const palette = paletteFromSamples(many([20, 120, 220], 60));
    const [hue] = rgbToHsl(hexToRgb(palette.accent));
    expect(hue).toBeGreaterThan(195);
    expect(hue).toBeLessThan(225);
    const accent = rgbToHsl(hexToRgb(palette.accent));
    const deep = rgbToHsl(hexToRgb(palette.accentDeep));
    expect(deep[2]).toBeLessThan(accent[2]);
    expect(palette.shellTint).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("puts readable ink on whatever accent the cover produces", () => {
    expect(inkOn("#c8321f")).toBe("#ffffff");
    expect(inkOn("#f5e04a")).toBe("#15171a");
    expect(contrast("#c8321f", "#ffffff")).toBeGreaterThan(4.5);
    const pale = paletteFromSamples(many([245, 224, 74], 60));
    expect(pale.onAccent).toBe("#15171a");
    expect(contrast(pale.accent, pale.onAccent)).toBeGreaterThan(4.5);
    const deep = paletteFromSamples(many([20, 60, 140], 60));
    expect(contrast(deep.accent, deep.onAccent)).toBeGreaterThan(4.5);
  });

  it("keeps the accent readable rather than pastel", () => {
    const palette = paletteFromSamples(many([250, 250, 250], 5).concat(many([240, 200, 200], 40)));
    const [, saturation] = rgbToHsl(hexToRgb(palette.accent));
    expect(saturation).toBeGreaterThan(0.4);
  });
});
