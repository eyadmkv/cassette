import { describe, expect, it } from "vitest";
import { DEFAULT_PALETTE } from "./palette";
import {
  PALETTE_CACHE_LIMIT,
  forgetPalettes,
  generatedSpineDataUri,
  generatedSpineSvg,
  rememberedPalette,
  rememberPalette,
  sampleCoverPalette,
} from "./spine-art";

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

describe("the palette cache", () => {
  const palette = { ...DEFAULT_PALETTE, accentDeep: "#123456" };

  it("hands a remembered palette back without reading the cover again", async () => {
    forgetPalettes();
    rememberPalette("https://covers.example/a.jpg", palette);
    // There is no window in these tests, so a read would answer null: the palette can only come
    // from the cache, which is what this proves.
    await expect(sampleCoverPalette("https://covers.example/a.jpg")).resolves.toEqual(palette);
  });

  it("remembers a cover that had no colours, so it is not read again for nothing", async () => {
    forgetPalettes();
    rememberPalette("https://covers.example/blank.jpg", null);
    expect(rememberedPalette("https://covers.example/blank.jpg")).toBeNull();
    await expect(sampleCoverPalette("https://covers.example/blank.jpg")).resolves.toBeNull();
  });

  it("drops the oldest cover once it is full, so scrolling cannot grow it without bound", () => {
    forgetPalettes();
    for (let index = 0; index <= PALETTE_CACHE_LIMIT; index += 1) {
      rememberPalette(`https://covers.example/${index}.jpg`, palette);
    }
    expect(rememberedPalette("https://covers.example/0.jpg")).toBeUndefined();
    expect(rememberedPalette(`https://covers.example/${PALETTE_CACHE_LIMIT}.jpg`)).toEqual(palette);
  });

  it("keeps a cover that is still being read newest, so it is not the next one dropped", () => {
    forgetPalettes();
    for (let index = 0; index < PALETTE_CACHE_LIMIT; index += 1) {
      rememberPalette(`https://covers.example/${index}.jpg`, palette);
    }
    // The oldest cover is read again, which is what a tape still on screen does on every render.
    rememberedPalette("https://covers.example/0.jpg");
    rememberPalette("https://covers.example/next.jpg", palette);
    expect(rememberedPalette("https://covers.example/0.jpg")).toEqual(palette);
    expect(rememberedPalette("https://covers.example/1.jpg")).toBeUndefined();
  });

  it("forgets everything on request", () => {
    forgetPalettes();
    rememberPalette("https://covers.example/a.jpg", palette);
    forgetPalettes();
    expect(rememberedPalette("https://covers.example/a.jpg")).toBeUndefined();
  });
});
