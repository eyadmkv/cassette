import { describe, expect, it, vi } from "vitest";
import {
  classifySpine,
  createSpineResolver,
  spineView,
  UNAVAILABLE_NOTICE,
  type Size,
  type SpineAlbum,
} from "./spines";

class MemoryStorage {
  private readonly entries = new Map<string, string>();

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }

  removeItem(key: string): void {
    this.entries.delete(key);
  }
}

const album = (id: string): SpineAlbum => ({ id, name: "Abbey Road", by: "The Beatles" });
const strip = { url: "https://coverartarchive.org/release/spine.jpg", types: ["spine"] };
const back = { url: "https://coverartarchive.org/release/back.jpg", types: ["back"] };
const sizes: Record<string, Size> = {
  [strip.url]: { width: 600, height: 32 },
  [back.url]: { width: 1200, height: 944 },

};
const measure = async (url: string) => sizes[url];
const found = {
  kind: "found",
  image: { url: strip.url, shape: "strip", width: 600, height: 32 },
};

describe("spine shape", () => {
  it("tells a strip, a wrap and anything else apart", () => {
    expect(classifySpine(["spine"], { width: 600, height: 32 })).toBe("strip");
    expect(classifySpine(["spine"], { width: 32, height: 600 })).toBe("strip");
    expect(classifySpine(["back"], { width: 1200, height: 944 })).toBe("wrap-edge");
    expect(classifySpine(["back", "spine"], { width: 1200, height: 944 })).toBe("wrap-edge");
    // A back panel with no spine flaps, a square back, a booklet spread, a bad size.
    expect(classifySpine(["back"], { width: 1200, height: 1030 })).toBeNull();
    expect(classifySpine(["back", "spine"], { width: 800, height: 800 })).toBeNull();
    expect(classifySpine(["back"], { width: 2000, height: 1000 })).toBeNull();
    expect(classifySpine(["back"], { width: 600, height: 32 })).toBeNull();
    expect(classifySpine(["spine"], { width: 0, height: 0 })).toBeNull();
  });

  it("prefers a standalone strip over a wrap listed before it", async () => {
    const resolver = createSpineResolver({ lookup: async () => [back, strip], measure, storage: null });
    expect(await resolver.resolve(album("a"))).toEqual(found);
  });

  it("uses the wrap edge when there is no strip, and misses otherwise", async () => {
    const wrap = createSpineResolver({ lookup: async () => [back], measure, storage: null });
    expect(await wrap.resolve(album("a"))).toMatchObject({ image: { shape: "wrap-edge" } });

    const square = createSpineResolver({
      lookup: async () => [back],

      measure: async () => ({ width: 500, height: 500 }),
      storage: null,
    });
    expect(await square.resolve(album("a"))).toEqual({ kind: "miss" });
  });

  it("reports an image that will not load as a failure, not a miss", async () => {
    const resolver = createSpineResolver({
      lookup: async () => [strip],
      measure: async () => Promise.reject(new Error("503")),
      storage: null,
    });
    expect(await resolver.resolve(album("a"))).toEqual({ kind: "error" });
  });
});

describe("what a tape draws", () => {
  it("draws the generated spine while pending, on a miss and on a failure", () => {
    for (const resolution of [undefined, { kind: "miss" }, { kind: "error" }] as const) {
      const view = spineView(resolution, "https://i.scdn.co/image/a", "OK Computer", "Radiohead");
      expect(view.shape).toBe("generated");
      expect(view.svg).toContain("SIDE A");
    }
    expect(spineView({ kind: "miss" }, undefined, "OK Computer", "Radiohead").notice).toBeUndefined();
    expect(spineView({ kind: "error" }, undefined, "OK Computer", "Radiohead").notice).toBe(UNAVAILABLE_NOTICE);
  });

  it("turns a horizontal strip upright and cuts one edge from a wrap", () => {
    const image = { url: strip.url, shape: "strip", width: 600, height: 32 } as const;
    const upright = spineView({ kind: "found", image }, undefined, "OK Computer", "Radiohead").svg;
    expect(upright).toContain('viewBox="0 0 32 600"');
    expect(upright).toContain('height="200" viewBox="0 0 32 600"');

    expect(upright).toContain("rotate(90)");

    const wrap = { url: back.url, shape: "wrap-edge", width: 1500, height: 1180 } as const;
    const edge = spineView({ kind: "found", image: wrap }, undefined, "OK Computer", "Radiohead").svg;
    expect(edge).toContain('viewBox="0 0 65 1180"');
    // The viewport has the crop's proportions, so nothing beside it can show.
    const [, width, height] = /width="([\d.]+)" height="([\d.]+)" viewBox="0 0 65 1180"/.exec(edge)!;
    expect(Number(width) / Number(height)).toBeCloseTo(65 / 1180);
    expect(edge).not.toContain("rotate");
  });
});

describe("album spine lookup cache", () => {
  it("persists a found spine so a second visit makes no request", async () => {
    const storage = new MemoryStorage();
    const firstLookup = vi.fn(async () => [strip]);
    const first = createSpineResolver({ lookup: firstLookup, measure, storage });
    expect(await first.resolve(album("spotify-album-1"))).toEqual(found);

    const secondLookup = vi.fn(async () => []);
    const second = createSpineResolver({ lookup: secondLookup, measure, storage });
    expect(await second.resolve(album("spotify-album-1"))).toEqual(found);
    expect(firstLookup).toHaveBeenCalledTimes(1);
    expect(secondLookup).not.toHaveBeenCalled();
  });

  it("caches a miss as a miss instead of retrying on a later render or visit", async () => {
    const storage = new MemoryStorage();
    const firstLookup = vi.fn(async () => []);
    const first = createSpineResolver({ lookup: firstLookup, storage });
    expect(await first.resolve(album("itunes-123"))).toEqual({ kind: "miss" });


    const secondLookup = vi.fn(async () => [strip]);
    const second = createSpineResolver({ lookup: secondLookup, storage });
    expect(await second.resolve(album("itunes-123"))).toEqual({ kind: "miss" });
    expect(firstLookup).toHaveBeenCalledTimes(1);
    expect(secondLookup).not.toHaveBeenCalled();
  });

  it("coalesces concurrent lookups for the same album", async () => {
    let release!: () => void;
    const lookup = vi.fn(
      () => new Promise<never[]>((resolve) => { release = () => resolve([]); }),
    );
    const resolver = createSpineResolver({ lookup, storage: new MemoryStorage() });
    const first = resolver.resolve(album("same"));
    const second = resolver.resolve(album("same"));
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    release();
    expect(await first).toEqual(await second);
  });

  it("spaces different MusicBrainz lookups by at least 1.1 seconds", async () => {
    let clock = 0;
    const starts: number[] = [];
    const resolver = createSpineResolver({
      storage: new MemoryStorage(),
      now: () => clock,
      wait: async (milliseconds) => { clock += milliseconds; },
      lookup: async () => {
        starts.push(clock);
        return [];
      },
    });


    await Promise.all(["one", "two", "three"].map((id) => resolver.resolve(album(id))));
    expect(starts).toEqual([0, 1_100, 2_200]);
  });

  it("keeps a failure for five minutes, then allows a new attempt", async () => {
    let clock = 0;
    const lookup = vi.fn()
      .mockRejectedValueOnce(new Error("could not reach"))
      .mockResolvedValueOnce([strip]);
    const resolver = createSpineResolver({
      lookup,
      measure,
      storage: new MemoryStorage(),
      now: () => clock,
      wait: async (milliseconds) => { clock += milliseconds; },
    });

    expect(await resolver.resolve(album("retry-me"))).toEqual({ kind: "error" });
    expect(await resolver.resolve(album("retry-me"))).toEqual({ kind: "error" });
    expect(lookup).toHaveBeenCalledTimes(1);

    clock += 5 * 60_000;
    expect(await resolver.resolve(album("retry-me"))).toEqual(found);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("looks nothing up while a service has asked for a wait", async () => {
    let clock = 0;
    const lookup = vi.fn()
      .mockRejectedValueOnce({ message: "HTTP 503", retryAfterMs: 600_000 })
      .mockResolvedValue([strip]);

    const storage = new MemoryStorage();
    const resolver = createSpineResolver({
      lookup,
      measure,
      storage,
      now: () => clock,
      wait: async (milliseconds) => { clock += milliseconds; },
    });

    const shelf = await Promise.all(["a", "b", "c"].map((id) => resolver.resolve(album(id))));
    expect(shelf).toEqual([{ kind: "error" }, { kind: "error" }, { kind: "error" }]);
    expect(lookup).toHaveBeenCalledTimes(1);

    // The failed album holds for the longer wait; the others were never asked about.
    clock += 5 * 60_000;
    expect(await resolver.resolve(album("a"))).toEqual({ kind: "error" });
    clock += 5 * 60_000;
    expect(await resolver.resolve(album("a"))).toEqual(found);
    expect(await resolver.resolve(album("b"))).toEqual(found);
  });
});
