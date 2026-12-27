import { describe, expect, it } from "vitest";
import { DEFAULT_PALETTE } from "./palette";
import { generatedSpineSvg, sampleCoverPalette } from "./spine-art";

describe("generated album spines", () => {
  it("uses the cover with top and bottom palette scrims and a SIDE A footer", () => {
    const svg = generatedSpineSvg("https://covers.example/ok-computer.jpg", "A", DEFAULT_PALETTE);

    expect(svg).toContain('width="44" height="200" viewBox="0 0 44 200"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(svg).toContain('href="https://covers.example/ok-computer.jpg"');
    expect(svg).toContain(`stop-color="${DEFAULT_PALETTE.accentDeep}" stop-opacity=".92"`);
    expect(svg).toContain('stop-opacity=".97"');
    expect(svg).toContain('fill="#eef4f8">SIDE A</text>');
    expect(svg).not.toContain("CAT.");
    expect(svg).not.toContain("OK Computer");
  });

  it("escapes URL characters before putting them in SVG attributes", () => {
    const svg = generatedSpineSvg("https://covers.example/a?x=1&y=2\"<cover>");
    expect(svg).toContain("https://covers.example/a?x=1&amp;y=2&quot;&lt;cover&gt;");
  });

  it("supports the side letter and a flat palette fallback when the cover is missing", () => {
    const svg = generatedSpineSvg(undefined, "B", DEFAULT_PALETTE);
    expect(svg).toContain(`<rect width="44" height="200" fill="${DEFAULT_PALETTE.accentDeep}"/>`);
    expect(svg).toContain("SIDE B</text>");
    expect(svg).not.toContain("linearGradient");
    expect(svg).not.toContain("<image");
  });

  it("falls back to the album cover when there is no image to sample", async () => {
    expect(await sampleCoverPalette(undefined)).toBeNull();
  });
});
