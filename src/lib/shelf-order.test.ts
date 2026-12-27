import { describe, expect, it } from "vitest";
import type { Album } from "./spotify/types";
import type { Track } from "./playback";
import { sortShelfAlbums } from "./shelf-order";

const album = (id: string, name: string, artists: string): Album => ({
  id, uri: `spotify:album:${id}`, name, artists,
});
const track = (id: string, albumId: string): Track => ({
  id: `spotify:track:${id}`, title: id, artist: "Artist", album: "Album", albumId: `spotify:album:${albumId}`, durationMs: 1000,
});

const albums = [album("a", "Third", "Zed"), album("b", "Second", "Alpha"), album("c", "First", "Beta")];

describe("saved album shelf order", () => {
  it("orders played albums newest-first, then keeps unplayed albums in saved order", () => {
    const sorted = sortShelfAlbums(albums, "recently-played", [track("1", "c"), track("2", "a"), track("3", "c")]);
    expect(sorted.map(({ id }) => id)).toEqual(["c", "a", "b"]);
    expect(albums.map(({ id }) => id)).toEqual(["a", "b", "c"]);
  });

  it("sorts by artist A to Z, with a stable album-name tie break", () => {
    const sorted = sortShelfAlbums(
      [album("z", "Zebra", "Same"), album("a", "Atlas", "Same"), ...albums],
      "artist-a-z",
    );
    expect(sorted.map(({ id }) => id)).toEqual(["b", "c", "a", "z", "a"]);
  });
});
