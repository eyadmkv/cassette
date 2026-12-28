import { describe, expect, it } from "vitest";
import {
  clearResume,
  readResume,
  readResumeEnabled,
  saveResume,
  writeResumeEnabled,
  type ResumeState,
} from "./resume";

class MemoryStorage implements Storage {
  private held = new Map<string, string>();
  get length() {
    return this.held.size;
  }
  clear() {
    this.held.clear();
  }
  getItem(key: string) {
    return this.held.get(key) ?? null;
  }
  key(index: number) {
    return [...this.held.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.held.delete(key);
  }
  setItem(key: string, value: string) {
    this.held.set(key, String(value));
  }
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-28T18:00:00Z");

const state = (overrides: Partial<ResumeState> = {}): ResumeState => ({
  route: { name: "album", id: "4aawyAB9vmqN3uQ7FjRGTy" },
  track: {
    id: "spotify:track:1",
    title: "Kid A",
    artist: "Radiohead",
    album: "Kid A",
    durationMs: 240_000,
  },
  positionMs: 61_000,
  savedAt: NOW - 60_000,
  ...overrides,
});

const stored = (storage: Storage) => storage.getItem("cassette.resume");

describe("what a launch restores", () => {
  it("keeps the page, the tape and the position", () => {
    const storage = new MemoryStorage();
    saveResume(state(), storage);
    const read = readResume(NOW, storage);
    expect(read?.route).toEqual({ name: "album", id: "4aawyAB9vmqN3uQ7FjRGTy" });
    expect(read?.track?.title).toBe("Kid A");
    expect(read?.positionMs).toBe(61_000);
  });

  it("keeps a restored tape's isrc, disc number, popularity and web URL", () => {
    const storage = new MemoryStorage();
    saveResume(
      state({
        track: {
          id: "spotify:track:1",
          title: "Kid A",
          artist: "Radiohead",
          album: "Kid A",
          durationMs: 240_000,
          discNumber: 2,
          spotifyUrl: "https://open.spotify.com/track/1",
          isrc: "GBAYE0000001",
          popularity: 55,
        },
      }),
      storage,
    );
    expect(readResume(NOW, storage)?.track).toMatchObject({
      discNumber: 2,
      spotifyUrl: "https://open.spotify.com/track/1",
      isrc: "GBAYE0000001",
      popularity: 55,
    });
  });

  it("never restores a position past the end of the tape", () => {
    const storage = new MemoryStorage();
    saveResume(state({ positionMs: 9_999_999 }), storage);
    expect(readResume(NOW, storage)?.positionMs).toBe(240_000);
  });

  it("counts an expired entry as nothing", () => {
    const storage = new MemoryStorage();
    saveResume(state({ savedAt: NOW - 31 * DAY }), storage);
    expect(readResume(NOW, storage)).toBeNull();
    // And the entry is still there to be overwritten, not a reason to fail.
    expect(stored(storage)).not.toBeNull();
  });

  it("counts a corrupt entry as nothing", () => {
    const broken = new MemoryStorage();
    broken.setItem("cassette.resume", "{not json");
    expect(readResume(NOW, broken)).toBeNull();

    const wrongShape = new MemoryStorage();
    wrongShape.setItem("cassette.resume", JSON.stringify({ route: "album", savedAt: NOW }));
    expect(readResume(NOW, wrongShape)).toBeNull();
  });

  it("does not restore a detail page that has no id", () => {
    const storage = new MemoryStorage();
    saveResume(state({ route: { name: "artist", id: "  " } }), storage);
    expect(readResume(NOW, storage)).toBeNull();
  });

  it("keeps a page that is not a detail page", () => {
    const storage = new MemoryStorage();
    saveResume(state({ route: { name: "library" } }), storage);
    expect(readResume(NOW, storage)?.route).toEqual({ name: "library" });
  });

  it("restores the page but no tape when nothing was playing", () => {
    const storage = new MemoryStorage();
    saveResume(state({ track: null, positionMs: 0 }), storage);
    const read = readResume(NOW, storage);
    expect(read?.route).toEqual({ name: "album", id: "4aawyAB9vmqN3uQ7FjRGTy" });
    expect(read?.track).toBeNull();
    expect(read?.positionMs).toBe(0);
  });
});

describe("the switch", () => {
  it("is on by default", () => {
    expect(readResumeEnabled(new MemoryStorage())).toBe(true);
  });

  it("stops saving once it is off, and leaves no entry behind", () => {
    const storage = new MemoryStorage();
    expect(saveResume(state(), storage)).toBe(true);
    expect(readResume(NOW, storage)).not.toBeNull();

    writeResumeEnabled(false, storage);
    // A save that races the switch, such as an effect cleanup after it flipped, is refused.
    expect(saveResume(state({ savedAt: NOW }), storage)).toBe(false);
    expect(readResumeEnabled(storage)).toBe(false);
    clearResume(storage);
    expect(stored(storage)).toBeNull();
    expect(readResume(NOW, storage)).toBeNull();
  });

  it("saves again once it is back on", () => {
    const storage = new MemoryStorage();
    writeResumeEnabled(false, storage);
    expect(saveResume(state(), storage)).toBe(false);
    writeResumeEnabled(true, storage);
    expect(saveResume(state(), storage)).toBe(true);
    expect(readResume(NOW, storage)?.track?.id).toBe("spotify:track:1");
  });
});
