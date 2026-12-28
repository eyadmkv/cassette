import { describe, expect, it } from "vitest";
import { albumRail, albums, albumTracks, applyScan, compareTracks, dedupe, isInside, pageOf, sortTracks } from "./index";
import type { AlbumSummary, LocalTrack, ScanReport } from "./types";

const track = (overrides: Partial<LocalTrack> = {}): LocalTrack => ({
  id: "/music/a/one.flac",
  path: "/music/a/one.flac",
  title: "One",
  artist: "Artist",
  albumArtist: "Artist",
  album: "Album",
  albumKey: "artist\u001falbum",
  durationMs: 1000,
  guessed: [],
  ...overrides,
});

const report = (folder: string, tracks: LocalTrack[]): ScanReport => ({
  folder,
  tracks,
  added: 0,
  changed: 0,
  removed: 0,
  read: 0,
  reused: 0,
  unreadable: [],
});

describe("folding a scan into the index", () => {
  it("replaces a track by its path rather than listing it twice", () => {
    const first = track();
    const again = track({ title: "One (Remastered)" });
    expect(dedupe([first, again])).toEqual([again]);
  });

  it("takes the scan as the truth for the folder it covered, so a deleted file leaves", () => {
    const index = [track(), track({ id: "/music/a/two.flac", path: "/music/a/two.flac" })];
    const after = applyScan(index, report("/music/a", [track()]));
    expect(after.map((entry) => entry.path)).toEqual(["/music/a/one.flac"]);
  });

  it("leaves tracks from another folder alone", () => {
    const index = [track(), track({ id: "/elsewhere/two.flac", path: "/elsewhere/two.flac" })];
    const after = applyScan(index, report("/music/a", [track()]));
    // The index keeps the order it had; the scan's entries follow.
    expect(after.map((entry) => entry.path)).toEqual(["/elsewhere/two.flac", "/music/a/one.flac"]);
  });

  it("does not confuse a folder with another whose name starts the same", () => {
    expect(isInside("/music", "/music/a.mp3")).toBe(true);
    expect(isInside("/music", "/musicology/a.mp3")).toBe(false);
    expect(isInside("C:\\Music\\", "C:\\Music\\A\\b.flac")).toBe(true);
    expect(isInside("/music", "/music")).toBe(true);
    expect(isInside("", "/music/a.mp3")).toBe(false);
  });
});

describe("the order an album is read in", () => {
  const geogaddi = "boards of canada\u001fgeogaddi";
  const kidA = "radiohead\u001fkid a";
  const a = track({ id: "a", path: "a", albumArtist: "Boards of Canada", album: "Geogaddi", albumKey: geogaddi, discNumber: 1, trackNumber: 2, title: "Gyroscope" });
  const b = track({ id: "b", path: "b", albumArtist: "boards of canada", album: "Geogaddi", albumKey: geogaddi, discNumber: 1, trackNumber: 1, title: "Ready Lets Go" });
  const c = track({ id: "c", path: "c", albumArtist: "Boards of Canada", album: "Geogaddi", albumKey: geogaddi, discNumber: 2, trackNumber: 1, title: "Dawn Chorus" });
  const noNumber = track({ id: "d", path: "d", albumArtist: "Boards of Canada", album: "Geogaddi", albumKey: geogaddi, title: "Untagged" });
  const other = track({ id: "e", path: "e", albumArtist: "Radiohead", album: "Kid A", albumKey: kidA, trackNumber: 1, title: "Everything" });

  it("sorts by album artist, then album, then disc, then track, ignoring case", () => {
    expect(sortTracks([other, a, c, b]).map((entry) => entry.id)).toEqual(["b", "a", "c", "e"]);
  });

  it("puts a track with no number last in its album rather than first", () => {
    expect(sortTracks([noNumber, a, b]).map((entry) => entry.id)).toEqual(["b", "a", "d"]);
  });

  it("is stable enough to be a comparator on its own", () => {
    expect(compareTracks(b, a)).toBeLessThan(0);
    expect(compareTracks(a, a)).toBe(0);
  });

  it("gives one album's tracks in playing order", () => {
    expect(albumTracks([c, other, b, a], "nothing\u001fmatch").map((entry) => entry.id)).toEqual([]);
    expect(albumTracks([c, other, b, a], geogaddi).map((entry) => entry.id)).toEqual(["b", "a", "c"]);
  });

  it("lists each album once, with the cover the scan cached", () => {
    const withArt = track({ id: "f", path: "f", albumKey: kidA, albumArtist: "Radiohead", album: "Kid A", artwork: "/cache/abc.jpg" });
    const list = albums([c, other, b, a, withArt]);
    expect(list.map((entry) => entry.album)).toEqual(["Geogaddi", "Kid A"]);
    expect(list[1].artwork).toBe("/cache/abc.jpg");
  });
});

describe("paging", () => {
  const many = Array.from({ length: 25 }, (_, index) => track({ id: `${index}`, path: `${index}`, trackNumber: index + 1 }));

  it("answers a page and where the next one starts", () => {
    const first = pageOf(many, 0, 10);
    expect(first.items).toHaveLength(10);
    expect(first.total).toBe(25);
    expect(first.next).toBe(10);
  });

  it("ends with a null rather than an offset past the end", () => {
    const last = pageOf(many, 20, 10);
    expect(last.items).toHaveLength(5);
    expect(last.next).toBeNull();
  });

  it("clamps an offset past the end instead of answering nonsense", () => {
    expect(pageOf(many, 900, 10)).toEqual({ items: [], total: 25, offset: 25, next: null });
    expect(pageOf(many, -5, 10).offset).toBe(0);
  });
});

describe("the album rail", () => {
  const album = (albumArtist: string, name: string): AlbumSummary => ({
    albumKey: `${albumArtist}\u0001${name}`,
    album: name,
    albumArtist,
    tracks: 3,
  });

  it("indexes albums, not tracks: one entry per album whatever its track count", () => {
    const rail = albumRail([album("Ada Winters", "Kite"), album("Ada Winters", "Rooftops"), album("Cedar & Ash", "Long Way")]);
    expect(rail.A).toEqual({ firstIndex: 0, count: 2 });
    expect(rail.C).toEqual({ firstIndex: 2, count: 1 });
  });

  it("files a name with no letter under #", () => {
    const rail = albumRail([album("50 Cent", "Get Rich"), album("Ada Winters", "Kite")]);
    expect(rail["#"]).toEqual({ firstIndex: 0, count: 1 });
    expect(rail.A).toEqual({ firstIndex: 1, count: 1 });
  });
});
