import { describe, expect, it } from "vitest";
import type { LocalTrack } from "./types";
import { albumSpineLines, singleFileName, splitMerged } from "./shelf";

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

describe("albumSpineLines", () => {
  it("prints a tagged album's tag and artist", () => {
    expect(albumSpineLines({ album: "Low Tide", albumArtist: "Marina Fell", tracks: 12 })).toEqual({
      title: "Low Tide",
      sub: "Marina Fell",
      subIsPath: false,
      side: null,
    });
  });

  it("names a folder tape from its path, and its count when the title was already specific", () => {
    expect(albumSpineLines({ album: "", albumArtist: "", folder: "Kitchen 2019", tracks: 300 })).toEqual({
      title: "Kitchen 2019",
      sub: "300 tracks",
      subIsPath: false,
      side: null,
    });
  });

  it("prints the parent and the generic folder for a folder called Music", () => {
    expect(albumSpineLines({ album: "", albumArtist: "", folder: "Eyad/Music", tracks: 40 })).toEqual({
      title: "Eyad",
      sub: "Music",
      subIsPath: true,
      side: null,
    });
  });
});

describe("singleFileName", () => {
  it("prints the filename as the title and the artist it names", () => {
    const named = singleFileName(track({ path: "D:\\Music\\Kitchen\\03 - Marina Fell - Low Tide.mp3" }), "D:\\Music");
    expect(named).toEqual({ title: "Low Tide", sub: "Marina Fell" });
  });

  it("falls back to the folder when the filename names no artist", () => {
    expect(singleFileName(track({ path: "D:\\Music\\Kitchen\\Low Tide.mp3" }), "D:\\Music").sub).toBe("Kitchen");
  });
});
