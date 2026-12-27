import { describe, expect, it } from "vitest";
import { DEFAULT_PALETTE } from "./palette";
import { generatedSpineSvg, generatedSpineDataUri, sampleCoverPalette } from "./spine-art";

describe("hybrid album spines", () => {
  it("keeps the B1 cover crop and scrims in the upper 60 percent", () => {
    const svg = generatedSpineSvg("https://covers.example/ok-computer.jpg", "OK Computer", "Radiohead", "A", DEFAULT_PALETTE);
    expect(svg).toContain('width="44" height="200" viewBox="0 0 44 200"');
    expect(svg).toContain('height="120" preserveAspectRatio="xMidYMid slice"');
    expect(svg).toContain('href="https://covers.example/ok-computer.jpg"');
    expect(svg).toContain(`stop-color="${DEFAULT_PALETTE.accentDeep}" stop-opacity=".92"`);
    expect(svg).toContain('stop-opacity=".97"');
  });

  it("prints a cream lower J-card with vertical artist, title, and SIDE A", () => {
    const svg = generatedSpineSvg("https://covers.example/ok-computer.jpg", "OK Computer", "Radiohead", "A", DEFAULT_PALETTE);
    expect(svg).toContain(`<rect y="120" width="44" height="80" fill="${DEFAULT_PALETTE.spineSurface}"/>`);
    expect(svg).toContain('font-variant="small-caps"');
    expect(svg).toContain('transform="rotate(-90 10 156)"');
    expect(svg).toContain(`fill="${DEFAULT_PALETTE.spineInk}">Radiohead</text>`);
    expect(svg).toContain("OK Computer");
    expect(svg).toContain(`fill="${DEFAULT_PALETTE.spineInk}"`);
    expect(svg).toContain("SIDE A");
  });

  it("escapes cover URLs, titles, and artists", () => {
    const svg = generatedSpineSvg("https://covers.example/a?x=1&y=2\"<cover>", "A <Title>", "A & B");
    expect(svg).toContain("https://covers.example/a?x=1&amp;y=2&quot;&lt;cover&gt;");
    expect(svg).toContain("A &lt;Title&gt;");
    expect(svg).toContain("A &amp; B");
  });

  it("uses an accent fallback and the requested side when cover art is missing", () => {
    const svg = generatedSpineSvg(undefined, "Abbey Road", "The Beatles", "B", DEFAULT_PALETTE);
    expect(svg).toContain(`<rect width="44" height="120" fill="${DEFAULT_PALETTE.accentDeep}"/>`);
    expect(svg).toContain("Abbey Road");
    expect(svg).toContain("SIDE B");
    expect(svg).not.toContain("linearGradient");
  });

  it("returns a data URI and falls back when there is no image to sample", async () => {
    const uri = generatedSpineDataUri(undefined, "In Rainbows", "Radiohead");
    expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(uri.slice("data:image/svg+xml,".length))).toContain("SIDE A");
    expect(await sampleCoverPalette(undefined)).toBeNull();
  });
});
