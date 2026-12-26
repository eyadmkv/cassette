import { describe, expect, it, vi } from "vitest";
import { createSpineResolver, type SpineAlbum } from "./spines";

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

describe("album spine lookup cache", () => {
  it("persists a found spine so a second visit makes no request", async () => {
    const storage = new MemoryStorage();
    const firstLookup = vi.fn(async () => "https://coverartarchive.org/release/spine.jpg");
    const first = createSpineResolver({ lookup: firstLookup, storage });

    expect(await first.resolve(album("spotify-album-1"))).toEqual({
      kind: "found",
      url: "https://coverartarchive.org/release/spine.jpg",
    });

    const secondLookup = vi.fn(async () => null);
    const second = createSpineResolver({ lookup: secondLookup, storage });
    expect(await second.resolve(album("spotify-album-1"))).toEqual({
      kind: "found",
      url: "https://coverartarchive.org/release/spine.jpg",
    });
    expect(firstLookup).toHaveBeenCalledTimes(1);
    expect(secondLookup).not.toHaveBeenCalled();
  });

  it("caches a miss as a miss instead of retrying on a later render or visit", async () => {
    const storage = new MemoryStorage();
    const firstLookup = vi.fn(async () => null);
    const first = createSpineResolver({ lookup: firstLookup, storage });
    expect(await first.resolve(album("itunes-123"))).toEqual({ kind: "miss" });

    const secondLookup = vi.fn(async () => "https://coverartarchive.org/should-not-run.jpg");
    const second = createSpineResolver({ lookup: secondLookup, storage });
    expect(await second.resolve(album("itunes-123"))).toEqual({ kind: "miss" });
    expect(firstLookup).toHaveBeenCalledTimes(1);
    expect(secondLookup).not.toHaveBeenCalled();
  });

  it("coalesces concurrent lookups for the same album", async () => {
    let release!: (url: string | null) => void;
    const lookup = vi.fn(
      () => new Promise<string | null>((resolve) => { release = resolve; }),
    );
    const resolver = createSpineResolver({ lookup, storage: new MemoryStorage() });
    const first = resolver.resolve(album("same"));
    const second = resolver.resolve(album("same"));
    await Promise.resolve();
    expect(lookup).toHaveBeenCalledTimes(1);
    release("https://coverartarchive.org/release/spine.jpg");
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
        return null;
      },
    });

    await Promise.all(["one", "two", "three"].map((id) => resolver.resolve(album(id))));
    expect(starts).toEqual([0, 1_100, 2_200]);
  });

  it("backs off transient failures, then allows a new attempt", async () => {
    let clock = 0;
    const lookup = vi.fn()
      .mockRejectedValueOnce(new Error("temporarily unavailable"))
      .mockResolvedValueOnce("https://coverartarchive.org/release/spine.jpg");
    const resolver = createSpineResolver({
      lookup,
      storage: new MemoryStorage(),
      now: () => clock,
      wait: async (milliseconds) => { clock += milliseconds; },
    });

    expect(await resolver.resolve(album("retry-me"))).toEqual({ kind: "error" });
    expect(await resolver.resolve(album("retry-me"))).toEqual({ kind: "error" });
    expect(lookup).toHaveBeenCalledTimes(1);

    clock += 5 * 60_000;
    expect(await resolver.resolve(album("retry-me"))).toEqual({
      kind: "found",
      url: "https://coverartarchive.org/release/spine.jpg",
    });
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});
