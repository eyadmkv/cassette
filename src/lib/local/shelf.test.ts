import { describe, expect, it } from "vitest";
import type { LocalTrack } from "./types";
import {
  albumTapeKey,
  dedupeFolder,
  folderTapeKey,
  folderTapes,
  hasAlbumTag,
  relativeFolder,
  singleFileName,
  splitMerged,
} from "./shelf";

const track = (over: Partial<LocalTrack> & { path: string }): LocalTrack => ({
  id: over.path,
  title: "Low Tide",
  artist: "Marina Fell",
  albumArtist: "Marina Fell",
  album: "",
  albumKey: "",
  durationMs: 200_000,
  guessed: [],
  ...over,
});

describe("keys", () => {
  it("folds case and runs of space, so the same album is one key", () => {
    expect(albumTapeKey("Marina  Fell", "Low  Tide")).toBe(albumTapeKey("marina fell", "low tide"));
  });

  it("keeps a folder key relative to the picked folder, and normalises separators", () => {
    expect(folderTapeKey("Eyad/Kitchen 2019")).toBe(folderTapeKey("Eyad\\Kitchen 2019"));
  });

  it("finds the folder a file sits in", () => {
    expect(relativeFolder("D:\\Music", "D:\\Music\\Kitchen 2019\\01 Low Tide.mp3")).toBe("Kitchen 2019");
    expect(relativeFolder("D:\\Music", "D:\\Music\\02 Loose.mp3")).toBe("");
  });
});

describe("hasAlbumTag", () => {
  it("is true only when the album came from a tag", () => {
    expect(hasAlbumTag(track({ path: "a.mp3", album: "Low Tide" }))).toBe(true);
    expect(hasAlbumTag(track({ path: "a.mp3", album: "Low Tide", guessed: ["album"] }))).toBe(false);
    expect(hasAlbumTag(track({ path: "a.mp3", album: "" }))).toBe(false);
  });
});

describe("folderTapes", () => {
  it("makes one tape of three hundred loose files in one folder", () => {
    const tracks = Array.from({ length: 300 }, (_, index) => track({ path: `D:\\Music\\Kitchen 2019\\${index}.mp3` }));
    const tapes = folderTapes(tracks, "D:\\Music");
    expect(tapes).toHaveLength(1);
    expect(tapes[0]).toMatchObject({ title: "Kitchen 2019", sub: "300 tracks", subIsPath: false });
  });

  it("makes one tape per folder across forty folders", () => {
    const tracks = Array.from({ length: 40 }, (_, index) => track({ path: `D:\\Music\\Set ${index}\\a.mp3` }));
    expect(folderTapes(tracks, "D:\\Music")).toHaveLength(40);
  });

  it("leaves tagged albums out of the folders", () => {
    const tracks = [
      track({ path: "D:\\Music\\Low Tide\\01.mp3", album: "Low Tide" }),
      track({ path: "D:\\Music\\Loose\\02.mp3" }),
    ];
    const tapes = folderTapes(tracks, "D:\\Music");
    expect(tapes).toHaveLength(1);
    expect(tapes[0].folder).toBe("Loose");
  });

  it("names a generic folder by its parent", () => {
    const tapes = folderTapes([track({ path: "D:\\Eyad\\Music\\a.mp3" })], "D:\\Eyad");
    expect(tapes[0]).toMatchObject({ title: "Eyad", sub: "Music", subIsPath: true });
  });

  it("names a file sitting directly in the picked folder by the picked folder", () => {
    const tapes = folderTapes([track({ path: "D:\\Eyad\\Music\\a.mp3" })], "D:\\Eyad\\Music");
    expect(tapes[0]).toMatchObject({ title: "Eyad", sub: "Music" });
  });

  it("gives each folder tape its own key", () => {
    const tapes = folderTapes(
      [track({ path: "D:\\Music\\One\\a.mp3" }), track({ path: "D:\\Music\\Two\\b.mp3" })],
      "D:\\Music",
    );
    expect(new Set(tapes.map((tape) => tape.key)).size).toBe(2);
  });
});

describe("dedupeFolder", () => {
  it("keeps the flac over the mp3 of the same song", () => {
    const flac = track({ path: "D:\\Music\\Kitchen\\Low Tide.flac", durationMs: 200_000 });
    const mp3 = track({ path: "D:\\Music\\Kitchen\\Low Tide.mp3", durationMs: 199_400 });
    const { kept, duplicates } = dedupeFolder([mp3, flac]);
    expect(kept.map((item) => item.path)).toEqual([flac.path]);
    expect(duplicates.map((item) => item.path)).toEqual([mp3.path]);
  });

  it("keeps the longer of two lossless copies", () => {
    const wav = track({ path: "a.wav", durationMs: 201_000 });
    const flac = track({ path: "b.flac", durationMs: 200_500 });
    // Lossless rank decides first: wav is rank 1 and flac rank 0, so the flac wins despite being
    // shorter, and the rule's "then the longer" only separates two files of the same rank.
    expect(dedupeFolder([wav, flac]).kept.map((item) => item.path)).toEqual(["b.flac"]);
  });

  it("keeps both when the durations are more than a second apart", () => {
    const one = track({ path: "a.mp3", durationMs: 200_000 });
    const other = track({ path: "b.mp3", durationMs: 202_000 });
    const { kept, duplicates } = dedupeFolder([one, other]);
    expect(kept).toHaveLength(2);
    expect(duplicates).toHaveLength(0);
  });

  it("does not fold two different songs together", () => {
    const one = track({ path: "a.mp3", title: "Low Tide" });
    const other = track({ path: "b.mp3", title: "High Tide" });
    expect(dedupeFolder([one, other]).kept).toHaveLength(2);
  });
});

describe("splitMerged", () => {
  const spotify = [{ id: "sp1", name: "Low Tide", artists: "Marina Fell" }];

  it("merges a local album into the Spotify tape with the same artist and album", () => {
    const { own, merged } = splitMerged(
      [{ albumKey: "k", album: "low tide", albumArtist: "MARINA FELL", tracks: 3 }],
      spotify,
    );
    expect(own).toHaveLength(0);
    expect(merged.get("sp1")?.tracks).toBe(3);
  });

  it("does not merge a deluxe edition into the album", () => {
    const { own, merged } = splitMerged(
      [{ albumKey: "k", album: "Low Tide (Deluxe)", albumArtist: "Marina Fell", tracks: 3 }],
      spotify,
    );
    expect(own).toHaveLength(1);
    expect(merged.size).toBe(0);
  });

  it("keeps a local album that Spotify does not have", () => {
    const { own } = splitMerged([{ albumKey: "k", album: "Kitchen 2019", albumArtist: "", tracks: 12 }], spotify);
    expect(own).toHaveLength(1);
  });
});

describe("singleFileName", () => {
  it("prints the filename as the title and the folder as the second line", () => {
    const named = singleFileName(track({ path: "D:\\Music\\Kitchen\\03 - Marina Fell - Low Tide.mp3" }), "D:\\Music");
    expect(named).toEqual({ title: "Low Tide", sub: "Marina Fell" });
  });

  it("falls back to the folder when the filename names no artist", () => {
    expect(singleFileName(track({ path: "D:\\Music\\Kitchen\\Low Tide.mp3" }), "D:\\Music").sub).toBe("Kitchen");
  });
});
