import { describe, expect, it } from "vitest";
import { labelPaletteForIntensity, paletteFromSamples, contrast, hslToHex } from "./palette";
import type { Rgb } from "./palette";
import type { ShelfSettings } from "./shelf-settings";

const settings = (overrides: Partial<ShelfSettings> = {}): ShelfSettings => ({
  labelIntensity: "medium",
  shelfOrder: "recently-played",
  playOnPull: true,
  rememberPosition: true,
  ...overrides,
});

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

describe("shelf settings persistence", () => {
  it("uses the product defaults when nothing is saved", async () => {
    const { readShelfSettings, DEFAULT_SHELF_SETTINGS } = await import("./shelf-settings");
    expect(readShelfSettings(new MemoryStorage() as unknown as Storage)).toEqual(DEFAULT_SHELF_SETTINGS);
  });

  it("round-trips the four settings and ignores invalid stored choices", async () => {
    const { readShelfSettings, writeShelfSettings } = await import("./shelf-settings");
    const storage = new MemoryStorage() as unknown as Storage;
    const chosen = settings({ labelIntensity: "high", shelfOrder: "artist-a-z", playOnPull: false, rememberPosition: false });
    storage.setItem("cassette-shelf-scroll:Saved albums", "320");
    storage.setItem("cassette-shelf-focus:Saved albums", JSON.stringify({ id: "x", index: 3 }));
    writeShelfSettings(chosen, storage);
    expect(readShelfSettings(storage)).toEqual(chosen);
    expect(storage.getItem("cassette-shelf-scroll:Saved albums")).toBeNull();
    expect(storage.getItem("cassette-shelf-focus:Saved albums")).toBeNull();
    storage.setItem("cassette.shelfSettings", JSON.stringify({ labelIntensity: "loud", shelfOrder: "added", playOnPull: "yes" }));
    expect(readShelfSettings(storage)).toEqual({
      labelIntensity: "medium", shelfOrder: "added", playOnPull: true, rememberPosition: true,
    });
    storage.setItem("cassette.shelfSettings", JSON.stringify({ shelfOrder: "oldest" }));
    expect(readShelfSettings(storage).shelfOrder).toBe("recently-played");
  });
});

describe("label colour intensity", () => {
  it("gives each level a distinct step while holding label text at 4.5:1", () => {
    const samples: Rgb[] = Array.from({ length: 80 }, (_, index) => {
      const color = hslToHex((index * 43) % 360, 0.75, 0.18 + ((index % 7) * 0.1));
      return [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
    });
    const source = paletteFromSamples(samples);
    const low = labelPaletteForIntensity(source, "low");
    const medium = labelPaletteForIntensity(source, "medium");
    const high = labelPaletteForIntensity(source, "high");
    for (const result of [low, medium, high]) {
      expect(contrast(result.spineSurface, result.spineInk)).toBeGreaterThanOrEqual(4.5);
    }
    expect(new Set([low.spineSurface, medium.spineSurface, high.spineSurface]).size).toBe(3);
    expect(low.accent).toBe(source.accent);
    expect(high.spineSurface).toBe(source.spineSurface);
  });
});
