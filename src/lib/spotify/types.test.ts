import { describe, expect, it } from "vitest";
import { bestImage, imageAtLeast, leadImage, pageOf, spineImage, thumbImage, toAlbum, toArtist, toPlaylist, toTrack, unwrapEntry } from "./types";

describe("track mapping", () => {
  it("maps a complete track", () => {
    const track = toTrack({
      uri: "spotify:track:1",
      name: "Night Bus",
      duration_ms: 210000,
      artists: [{ name: "A" }, { name: "B" }],
      album: { name: "Late", images: [{ url: "small.jpg", width: 64 }, { url: "big.jpg", width: 640 }] },
      popularity: 55,
      disc_number: 2,
      external_urls: { spotify: "https://open.spotify.com/track/1" },
    });
    expect(track).toMatchObject({
      id: "spotify:track:1",
      title: "Night Bus",
      artist: "A, B",
      album: "Late",
      artworkUrl: "big.jpg",
      durationMs: 210000,
      popularity: 55,
      discNumber: 2,
      spotifyUrl: "https://open.spotify.com/track/1",
    });
  });

  it("ignores absent or invalid disc numbers", () => {
    expect(toTrack({ uri: "spotify:track:6", name: "No disc" })?.discNumber).toBeUndefined();
    expect(toTrack({ uri: "spotify:track:7", name: "Invalid disc", disc_number: 0 })?.discNumber).toBeUndefined();
    expect(toTrack({ uri: "spotify:track:8", name: "Fractional disc", disc_number: 1.5 })?.discNumber).toBeUndefined();
  });

  it("accepts only Spotify's official web host for links", () => {
    const track = toTrack({
      uri: "spotify:track:4",
      name: "Link test",
      external_urls: { spotify: "https://open.spotify.com.evil.example/track/4" },
    });
    expect(track?.spotifyUrl).toBeUndefined();
  });

  it("refuses a payload with no identity rather than rendering an empty row", () => {
    expect(toTrack(null)).toBeNull();
    expect(toTrack({ name: "No id" })).toBeNull();
    expect(toTrack({ uri: "spotify:track:1" })).toBeNull();
  });

  it("survives missing album, artwork and duration", () => {
    const track = toTrack({ uri: "spotify:track:2", name: "Bare" });
    expect(track).toMatchObject({ album: "", artworkUrl: undefined, durationMs: 0 });
    expect(track?.artist).toBe("Unknown artist");
  });

  it("falls back to the outer album when a playlist entry carries one", () => {
    const track = toTrack(
      { uri: "spotify:track:3", name: "Entry" },
      { name: "Outer", images: [{ url: "outer.jpg", width: 300 }] },
    );
    expect(track?.album).toBe("Outer");
    expect(track?.artworkUrl).toBe("outer.jpg");
  });
});

describe("album, artist and playlist mapping", () => {
  it("maps an album with a partial release date", () => {
    const album = toAlbum({
      uri: "spotify:album:1",
      name: "Salt Air",
      album_type: "album",
      release_date: "2020-11",
      release_date_precision: "month",
      total_tracks: 9,
      artists: [{ name: "Mara Vale" }],
      images: [
        { url: "small.jpg", width: 64, height: 64 },
        { url: "spine.jpg", width: 300, height: 300 },
        { url: "cover.jpg", width: 640, height: 640 },
      ],
    });
    expect(album).toMatchObject({
      name: "Salt Air",
      albumType: "album",
      releaseDate: "2020-11",
      releasePrecision: "month",
      totalTracks: 9,
      artists: "Mara Vale",
      image: "cover.jpg",
      spineImage: "spine.jpg",
    });
  });

  it("keeps an artist's popularity and genres", () => {
    const artist = toArtist({ id: "abc", name: "Quiet Engines", popularity: 62, genres: ["ambient"] });
    expect(artist).toMatchObject({ popularity: 62, genres: ["ambient"] });
  });

  it("reads a playlist's track count from either payload shape", () => {
    const modern = toPlaylist({ id: "p1", name: "Mix", tracks: { total: 12 } });
    const legacy = toPlaylist({ id: "p2", name: "Mix", items: { total: 7 } });
    expect(modern?.trackCount).toBe(12);
    expect(legacy?.trackCount).toBe(7);
  });

  it("drops a playlist with no name", () => {
    expect(toPlaylist({ id: "p3" })).toBeNull();
  });
});

describe("images and pages", () => {
  it("picks the largest image", () => {
    expect(
      bestImage([
        { url: "a", width: 300 },
        { url: "b", width: 640 },
        { url: "c" },
      ]),
    ).toBe("b");
    expect(bestImage([])).toBeUndefined();
    expect(bestImage(undefined)).toBeUndefined();
  });

  it("picks the smallest cover large enough for the shelf and falls back when needed", () => {
    expect(spineImage([
      { url: "tiny.jpg", width: 64, height: 64 },
      { url: "medium.jpg", width: 300, height: 300 },
      { url: "large.jpg", width: 640, height: 640 },
    ])).toBe("medium.jpg");
    expect(spineImage([{ url: "only.jpg", width: 64, height: 64 }])).toBe("only.jpg");
    expect(spineImage([])).toBeUndefined();
  });

  it("asks each surface for the variant nearest the size it draws", () => {
    const ladder = [
      { url: "tiny.jpg", width: 64, height: 64 },
      { url: "medium.jpg", width: 300, height: 300 },
      { url: "large.jpg", width: 640, height: 640 },
    ];
    // A 48px row at 2x wants 96 device pixels: the 300 is the smallest that covers it.
    expect(thumbImage(ladder)).toBe("medium.jpg");
    // The 160px lead card at 2x wants 320, and the 300 is the nearest below it: the 640 would be
    // four times the bytes for pixels the card never shows.
    expect(leadImage(ladder)).toBe("medium.jpg");
    expect(imageAtLeast(ladder, 320)).toBe("large.jpg");
    // Nothing big enough: the largest is still better than nothing.
    expect(imageAtLeast([{ url: "only.jpg", width: 64, height: 64 }], 240)).toBe("only.jpg");
    expect(imageAtLeast([], 240)).toBeUndefined();
  });

  it("carries the variant each surface needs on the mapped types", () => {
    const images = [
      { url: "tiny.jpg", width: 64, height: 64 },
      { url: "medium.jpg", width: 300, height: 300 },
      { url: "large.jpg", width: 640, height: 640 },
    ];
    const album = toAlbum({ id: "a1", name: "Late", images });
    const artist = toArtist({ id: "ar1", name: "A", images });
    const playlist = toPlaylist({ id: "p1", name: "Mix", images });
    // The full-size cover is still the largest: the deck and the album page draw it big.
    expect(album?.image).toBe("large.jpg");
    expect(album?.spineImage).toBe("medium.jpg");
    expect(album?.thumbImage).toBe("medium.jpg");
    expect(album?.leadImage).toBe("medium.jpg");
    expect(artist?.leadImage).toBe("medium.jpg");
    expect(playlist?.leadImage).toBe("medium.jpg");
    expect(artist?.thumbImage).toBe("medium.jpg");
    // A playlist tape has the same 110px face an album tape has.
    expect(playlist?.spineImage).toBe("medium.jpg");
    expect(playlist?.thumbImage).toBe("medium.jpg");
    expect(playlist?.image).toBe("large.jpg");
  });

  it("filters malformed rows out of a page instead of failing the page", () => {
    const page = pageOf(
      { items: [{ uri: "spotify:track:1", name: "Good" }, null, { name: "bad" }], total: 3 },
      toTrack,
    );
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
  });

  it("returns an empty page for a non-object payload", () => {
    expect(pageOf(null, toTrack)).toEqual({ items: [], total: 0, offset: 0 });
  });

  it("unwraps playlist entries in both known shapes", () => {
    expect(unwrapEntry({ item: { name: "new" } })).toEqual({ name: "new" });
    expect(unwrapEntry({ track: { name: "old" } })).toEqual({ name: "old" });
    expect(unwrapEntry({ name: "bare" })).toEqual({ name: "bare" });
    expect(unwrapEntry(null)).toBeNull();
  });
});

describe("resource ids and playback uris", () => {
  it("keeps the bare id for URLs and the uri for the player", () => {
    const album = toAlbum({ id: "abc", uri: "spotify:album:abc", name: "Late" });
    expect(album?.id).toBe("abc");
    expect(album?.uri).toBe("spotify:album:abc");
  });

  it("derives the id when only a uri is given", () => {
    const artist = toArtist({ uri: "spotify:artist:xyz", name: "Quiet Engines" });
    expect(artist?.id).toBe("xyz");
    expect(artist?.uri).toBe("spotify:artist:xyz");
  });
});
