import { describe, expect, it } from "vitest";
import { buildCrate, crateAlbums, crateArtist, crateLetter, cratePaletteArt, cratePrefixIndex } from "./crate";
import { toAlbum, type Album } from "./spotify/types";

const album = (id: string, name: string, artists: string, artistIds?: string[]): Album => ({
  id,
  uri: `spotify:album:${id}`,
  name,
  artists,
  ...(artistIds ? { artistIds } : {}),
});

const library = (): Album[] => [
  album("1", "Kid A", "Radiohead", ["radiohead"]),
  album("2", "Amnesiac", "Radiohead", ["radiohead"]),
  album("3", "Back in Black", "AC/DC", ["acdc"]),
  album("4", "Édith", "Édith Piaf", ["piaf"]),
  album("5", "Random Access Memories", "Daft Punk", ["daft"]),
  album("6", "Homework", "Daft Punk", ["daft"]),
  album("7", "Untitled", ""),
  album("8", "Thriller", "Michael Jackson, Vincent Price", ["michael"]),
];

const letters = (crate: ReturnType<typeof buildCrate>) =>
  crate.items.filter((item) => item.kind === "letter").map((item) => (item.kind === "letter" ? item.letter : ""));

describe("the crate's filing", () => {
  it("opens each letter with a divider, then the artist's tab, then their records", () => {
    const crate = buildCrate(library());
    expect(crate.items.slice(0, 3).map((item) => item.kind)).toEqual(["letter", "artist", "album"]);
    const first = crate.items[0];
    expect(first.kind === "letter" ? first.letter : "").toBe("A");
    const tab = crate.items[1];
    expect(tab.kind === "artist" ? tab.artist : "").toBe("AC/DC");
    const record = crate.items[2];
    expect(record.kind === "album" ? record.album.name : "").toBe("Back in Black");
  });

  it("gives an artist one tab however many records they have, in the order the shelf had", () => {
    const crate = buildCrate(library());
    const daft = crate.items.filter((item) => item.kind === "artist" && item.artist === "Daft Punk");
    expect(daft).toHaveLength(1);
    const names = crate.items
      .filter((item): item is Extract<typeof item, { kind: "album" }> => item.kind === "album")
      .filter((item) => item.artist === "Daft Punk")
      .map((item) => item.album.name);
    expect(names).toEqual(["Random Access Memories", "Homework"]);
  });

  it("counts each letter and points the rail at that letter's divider", () => {
    const crate = buildCrate(library());
    expect(crate.letters.D?.count).toBe(2);
    expect(crate.letters.R?.count).toBe(2);
    const divider = crate.items.findIndex((item) => item.kind === "letter" && item.letter === "R");
    expect(crate.letters.R?.firstIndex).toBe(divider);
    expect(crate.items[divider].kind).toBe("letter");
  });

  it("files an accented name under its letter", () => {
    const crate = buildCrate(library());
    expect(crate.letters.E?.count).toBe(1);
    expect(crateLetter("Édith Piaf")).toBe("E");
  });

  it("files an Arabic name under its Latin equivalent and leaves the name alone", () => {
    const crate = buildCrate([...library(), album("10", "Cairo", "أمل", ["amal"])]);
    expect(crateLetter("أمل")).toBe("A");
    expect(letters(crate)).toEqual(["A", "D", "E", "M", "R"]);
    // The label is Spotify's spelling, untouched.
    const tab = crate.items.find((item) => item.kind === "artist" && item.artist === "أمل");
    expect(tab?.kind).toBe("artist");
    // And it stands inside the A run, behind the A divider and before the D divider.
    const at = crate.items.findIndex((item) => item.kind === "artist" && item.artist === "أمل");
    const aDivider = crate.items.findIndex((item) => item.kind === "letter" && item.letter === "A");
    const dDivider = crate.items.findIndex((item) => item.kind === "letter" && item.letter === "D");
    expect(at > aDivider && at < dDivider).toBe(true);
    expect(crate.letters.A?.count).toBe(2);
  });

  it("puts two Arabic names that share a letter in one run behind one divider", () => {
    const crate = buildCrate([
      album("20", "Cairo", "أمل", ["amal"]),
      album("21", "Beirut", "علي", ["ali"]),
    ]);
    expect(crateLetter("أمل")).toBe("A");
    expect(crateLetter("علي")).toBe("A");
    expect(letters(crate)).toEqual(["A"]);
    expect(crate.letters.A?.count).toBe(2);
    expect(crate.items.filter((item) => item.kind === "artist")).toHaveLength(2);
    expect(crate.items.filter((item) => item.kind === "letter")).toHaveLength(1);
  });

  it("files a name that opens with a digit after Z, and says so", () => {
    // The rail is 26 letters: SHELF_LETTERS, LetterIndex and letterAvailability are all
    // keyed on ShelfLetter, so a numeric divider would be one the rail cannot reach and
    // typing cannot find. Digits therefore stay in the unfiled run until the rail itself
    // grows a divider for them, which is the shelf's half, not this file's.
    const crate = buildCrate([...library(), album("9", "Get Rich", "50 Cent", ["fifty"])]);
    expect(crateLetter("50 Cent")).toBeUndefined();
    expect(crate.letters.C?.count).toBeUndefined();
    // After the last letter divider, with the other record the rail cannot reach.
    const lastDivider = crate.items.reduce((at, item, index) => (item.kind === "letter" ? index : at), -1);
    const fifty = crate.items.findIndex((item) => item.kind === "artist" && item.artist === "50 Cent");
    expect(fifty > lastDivider).toBe(true);
    // The library already carries one record with no credit, so two records are unfiled.
    expect(crate.unfiled).toBe(2);
  });

  it("opens each letter once, in A to Z order, even with Arabic names in the crate", () => {
    const crate = buildCrate([
      ...library(),
      album("20", "Cairo", "أمل", ["amal"]),
      album("21", "Beirut", "علي", ["ali"]),
      album("22", "Khartoum", "خالد", ["khaled"]),
    ]);
    const order = letters(crate);
    expect(order).toEqual(["A", "D", "E", "H", "M", "R"]);
    expect(new Set(order).size).toBe(order.length);
    for (const letter of order) {
      const divider = crate.items.findIndex((item) => item.kind === "letter" && item.letter === letter);
      expect(crate.letters[letter]?.firstIndex).toBe(divider);
    }
  });

  it("files a record with no artist credit after Z and says so in the count", () => {
    const crate = buildCrate(library());
    expect(crate.unfiled).toBe(1);
    const last = crate.items[crate.items.length - 1];
    expect(last.kind === "album" ? last.album.name : "").toBe("Untitled");
    expect(crateArtist(library()[6])).toBe("Unknown artist");
  });

  it("keeps every record", () => {
    const albums = library();
    expect(crateAlbums(buildCrate(albums))).toHaveLength(albums.length);
  });

  it("lands a typed prefix on the artist tab", () => {
    const crate = buildCrate(library());
    const tab = crate.items.findIndex((item) => item.kind === "artist" && item.artist === "Daft Punk");
    expect(cratePrefixIndex(crate, "daft")).toBe(tab);
    expect(cratePrefixIndex(crate, "zz")).toBe(-1);
  });

  it("keeps one tab when the same artist is credited two ways but carries one id", () => {
    const crate = buildCrate([
      album("11", "One", "The Cure", ["cure"]),
      album("12", "Two", "the cure", ["cure"]),
    ]);
    expect(crate.items.filter((item) => item.kind === "artist")).toHaveLength(1);
    expect(crate.items.filter((item) => item.kind === "album")).toHaveLength(2);
  });
});

describe("the album mapper", () => {
  it("keeps the artist ids the crate needs", () => {
    const mapped = toAlbum({
      id: "1",
      uri: "spotify:album:1",
      name: "Kid A",
      artists: [{ id: "radiohead", name: "Radiohead" }, { id: "guest", name: "Guest" }],
    });
    expect(mapped?.artistIds).toEqual(["radiohead", "guest"]);
  });

  it("leaves artistIds out when the payload has none", () => {
    const mapped = toAlbum({ id: "2", uri: "spotify:album:2", name: "Untitled" });
    expect(mapped?.artistIds).toBeUndefined();
  });
});

describe("crate order", () => {
  it("files by letter and name by default", () => {
    const crate = buildCrate([album("1", "Record one", "Beta"), album("2", "Record two", "Alpha")]);
    const artists = crate.items.filter((item) => item.kind === "artist").map((item) => item.artist);
    expect(artists).toEqual(["Alpha", "Beta"]);
  });

  it("files by record count when asked, with the name breaking a tie", () => {
    const crate = buildCrate(
      [
        album("1", "A one", "Alpha"),
        album("2", "B one", "Beta"),
        album("3", "A two", "Alpha"),
        album("4", "C one", "Cee"),
      ],
      "records",
    );
    const artists = crate.items.filter((item) => item.kind === "artist").map((item) => item.artist);
    // Alpha holds two records, so it leads; Beta and Cee tie at one each and go by name.
    expect(artists).toEqual(["Alpha", "Beta", "Cee"]);
    // No letters: the run is no longer in letter order, so a divider would lie.
    expect(crate.items.some((item) => item.kind === "letter")).toBe(false);
    expect(Object.keys(crate.letters)).toHaveLength(0);
  });
});

describe("cratePaletteArt", () => {
  const album = (id: string, extra: { spineImage?: string } = {}) => ({
    id,
    uri: `spotify:album:${id}`,
    name: `Record ${id}`,
    artists: "Autechre",
    artistIds: ["artist-autechre"],
    image: `https://i.scdn.co/image/large-${id}.jpg`,
    ...extra,
  });

  /** The artist tab's own key, which is what the crate's spines are keyed by. */
  const tabKey = (crate: ReturnType<typeof buildCrate>) =>
    crate.items.find((item) => item.kind === "artist")?.key ?? "";

  it("gives the palette the spine variant and the front the largest", () => {
    const crate = buildCrate([album("1", { spineImage: "https://i.scdn.co/image/medium-1.jpg" })]);
    expect(cratePaletteArt(crate).get(tabKey(crate))).toBe("https://i.scdn.co/image/medium-1.jpg");
  });

  it("keeps the largest for the record standing at the front, which is decoded anyway", () => {
    const crate = buildCrate([
      album("3", { spineImage: "https://i.scdn.co/image/medium-3.jpg" }),
      { ...album("4", { spineImage: "https://i.scdn.co/image/medium-4.jpg" }), artists: "Boards of Canada", artistIds: ["artist-boc"] },
    ]);
    const front = tabKey(crate);
    expect(cratePaletteArt(crate, front).get(front)).toBe("https://i.scdn.co/image/large-3.jpg");
    // Every other spine still takes the small variant.
    expect(cratePaletteArt(crate, front).get("artist:artist-boc")).toBe("https://i.scdn.co/image/medium-4.jpg");
  });

  it("falls back to the largest when the album arrived without a ladder", () => {
    const crate = buildCrate([album("2")]);
    expect(cratePaletteArt(crate).get(tabKey(crate))).toBe("https://i.scdn.co/image/large-2.jpg");
  });
});
