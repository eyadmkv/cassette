import { describe, expect, it } from "vitest";
import type { Track } from "./playback";
import { groupAlbumSides } from "./album-sides";

const track = (id: string, discNumber?: number): Track => ({
  id: `spotify:track:${id}`,
  title: id,
  artist: "Artist",
  album: "Album",
  durationMs: 1000,
  discNumber,
});

describe("album sides", () => {
  it("groups multiple numbered discs in ascending order and assigns sequential letters", () => {
    const tracks = [track("d3", 4), track("b2", 2), track("d4", 4), track("b1", 2)];
    const sides = groupAlbumSides(tracks);
    expect(sides?.map(({ label, discNumber, tracks: sideTracks }) => ({
      label, discNumber, ids: sideTracks.map(({ id }) => id),
    }))).toEqual([
      { label: "A", discNumber: 2, ids: ["spotify:track:b2", "spotify:track:b1"] },
      { label: "B", discNumber: 4, ids: ["spotify:track:d3", "spotify:track:d4"] },
    ]);
    expect(tracks.map(({ id }) => id)).toEqual([
      "spotify:track:d3", "spotify:track:b2", "spotify:track:d4", "spotify:track:b1",
    ]);
  });

  it("keeps a single-disc or unnumbered album on the existing unsegmented path", () => {
    expect(groupAlbumSides([track("a", 1), track("b", 1)])).toBeNull();
    expect(groupAlbumSides([track("a"), track("b")])).toBeNull();
  });

  it("does not invent a side boundary for a partially numbered list", () => {
    expect(groupAlbumSides([track("a", 1), track("b"), track("c", 2)])).toBeNull();
  });

  it("continues lettering after Z for a large multi-disc set", () => {
    const sides = groupAlbumSides(Array.from({ length: 27 }, (_, index) => track(String(index), index + 1)));
    expect(sides?.[25].label).toBe("Z");
    expect(sides?.[26].label).toBe("AA");
  });
});
