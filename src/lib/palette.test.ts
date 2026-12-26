import { describe, expect, it } from "vitest";
import {
  contrast,
  DEFAULT_PALETTE,
  dominantHue,
  hslToHex,
  inkOn,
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
