import { describe, expect, it } from "vitest";
import { DEFAULT_PALETTE } from "./palette";
import { generatedSpineSvg, sampleCoverPalette, wrapSpineTitle } from "./spine-art";

describe("generated album spines", () => {
  it("wraps at word boundaries without dropping or clipping title words", () => {
    const title = "A Long Way Through The Dark Side Of The Moon";
    const lines = wrapSpineTitle(title, 14);
    expect(lines.join(" ")).toBe(title);
    expect(lines.length).toBeGreaterThan(1);
  });

  it("keeps a single long word whole instead of cutting it in half", () => {
    const word = "Supercalifragilisticexpialidocious";
    expect(wrapSpineTitle(word, 14)).toEqual([word]);
  });

  it("prints escaped title type, a catalogue mark, and the sampled palette", () => {
    const svg = generatedSpineSvg("A <Title> & Night", "spotify:album:abc123", DEFAULT_PALETTE);
    expect(svg).toContain("A &lt;Title&gt; &amp;");
    expect(svg).toContain(">Night</text>");
    expect(svg).toContain("CAT. BC123");
    expect(svg).toContain(`fill="${DEFAULT_PALETTE.accent}"`);
    expect(svg).toContain(`fill="${DEFAULT_PALETTE.onAccent}"`);
  });

  it("falls back to the album cover when there is no image to sample", async () => {
    expect(await sampleCoverPalette(undefined)).toBeNull();
  });
});
