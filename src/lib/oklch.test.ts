import { describe, expect, it } from "vitest";
import { ACCENT_MIN_CONTRAST, contrast, DEFAULT_PALETTE, inkOn, LABEL_PAPER } from "./palette";
import type { Theme } from "./theme";
import { clampAccentForText } from "./oklch";

describe("cover accents used for lyric text", () => {
  it.each([
    ["a light cover accent on label paper", "#d5c83e", "#f7f8f8", "#15171a"],
    ["a dark cover accent on a dark label", "#493779", "#272b2f", "#e9ebec"],
  ])("mixes %s toward its ink until it reaches 4.5:1", (_name, accent, paper, ink) => {
    expect(contrast(accent, paper)).toBeLessThan(4.5);
    const readable = clampAccentForText(accent, paper, ink);
    expect(readable).not.toBe(accent);
    expect(contrast(readable, paper)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps an accent that already clears the text floor unchanged", () => {
    const accent = "#304c82";
    expect(contrast(accent, LABEL_PAPER.light)).toBeGreaterThanOrEqual(4.5);
    expect(clampAccentForText(accent, LABEL_PAPER.light, inkOn(LABEL_PAPER.light))).toBe(accent);
  });

  it.each(["light", "dark"] as const)("clears the themed label paper in %s", (theme: Theme) => {
    const paper = LABEL_PAPER[theme];
    const textAccent = clampAccentForText(DEFAULT_PALETTE.accent, paper, inkOn(paper));
    expect(contrast(textAccent, paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(DEFAULT_PALETTE.accent, paper)).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
  });
});
