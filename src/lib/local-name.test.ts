import { describe, expect, it } from "vitest";
import { GENERIC_FOLDERS, isGenericFolder, nameFolder, nameFolders, writtenName } from "./local-name";

describe("writtenName", () => {
  it("drops an extension the file carries", () => {
    expect(writtenName("Low Tide.flac").title).toBe("Low Tide");
    expect(writtenName("track.m4a").title).toBe("track");
  });

  it("keeps a dot that is not an extension", () => {
    // Five letters or fewer is an extension; a longer tail is part of the name.
    expect(writtenName("Take 5.version2").title).toBe("Take 5.version2");
    expect(writtenName("Mrs. Robinson.mp3").title).toBe("Mrs. Robinson");
  });

  it("drops a leading track number in every shape a ripper writes", () => {
    for (const name of ["01 - Low Tide.mp3", "01. Low Tide.mp3", "1) Low Tide.mp3", "A1 - Low Tide.mp3", "B02- Low Tide.mp3"]) {
      expect(writtenName(name).title).toBe("Low Tide");
    }
  });

  it("keeps a number whose separator has no space after it", () => {
    // The rule asks for whitespace after the separator, so `01_Low` is not a track number: the
    // underscore becomes a space and the number stays part of the name.
    expect(writtenName("01_Low Tide.mp3").title).toBe("01 Low Tide");
    // A disc letter with only a space after it is the same case: the separator is what marks it.
    expect(writtenName("A1 Low Tide.mp3").title).toBe("A1 Low Tide");
  });

  it("does not eat a leading number that has no separator after it", () => {
    expect(writtenName("1999.mp3").title).toBe("1999");
    expect(writtenName("2 Hearts.mp3").title).toBe("2 Hearts");
  });

  it("splits Artist - Title when the dash is the only one and the left side is short", () => {
    expect(writtenName("Marina Fell - Low Tide.mp3")).toEqual({ artist: "Marina Fell", title: "Low Tide" });
  });

  it("does not split on a dash inside a title, or on a long left side", () => {
    expect(writtenName("Low Tide - Reprise - Live.mp3").title).toBe("Low Tide - Reprise - Live");
    const long = `${"a".repeat(41)} - Low Tide.mp3`;
    expect(writtenName(long)).toEqual({ title: `${"a".repeat(41)} - Low Tide` });
  });

  it("turns underscores into spaces and collapses runs of whitespace", () => {
    expect(writtenName("Low___Tide   (Remastered) .mp3").title).toBe("Low Tide (Remastered)");
  });

  it("prints Untitled when nothing is left", () => {
    expect(writtenName(".mp3").title).toBe("Untitled");
    expect(writtenName("07 - .mp3").title).toBe("Untitled");
  });

  it("changes nothing when run over its own output", () => {
    const once = writtenName("03 - Marina Fell - Low_Tide.mp3");
    const twice = writtenName(once.title);
    expect(twice.title).toBe(once.title);
  });
});

describe("generic folders", () => {
  it("holds the names that say where music lands, case-folded", () => {
    for (const name of ["Music", "my music", "Downloads", "iTunes Media", "New folder", "Spotify"]) {
      expect(isGenericFolder(name)).toBe(true);
    }
    expect(GENERIC_FOLDERS.length).toBeGreaterThan(10);
  });

  it("does not treat a name a person chose as generic", () => {
    for (const name of ["Kitchen 2019", "Eyad", "Omar", "Sunday tapes"]) {
      expect(isGenericFolder(name)).toBe(false);
    }
  });
});

describe("nameFolder", () => {
  it("names a specific folder by itself, with its count", () => {
    expect(nameFolder({ path: "Kitchen 2019", count: 300 })).toEqual({
      title: "Kitchen 2019",
      sub: "300 tracks",
      subIsPath: false,
      full: "Kitchen 2019",
    });
  });

  it("counts one track in the singular", () => {
    expect(nameFolder({ path: "Kitchen 2019", count: 1 }).sub).toBe("1 track");
  });

  it("prints the parent as the name and the generic folder as line 2", () => {
    expect(nameFolder({ path: "Eyad/Music", count: 40 })).toMatchObject({ title: "Eyad", sub: "Music", subIsPath: true });
  });

  it("drops a generic segment in the middle", () => {
    expect(nameFolder({ path: "Eyad/Downloads/Music", count: 40 })).toMatchObject({ title: "Eyad", sub: "Music" });
  });

  it("never prints a generic name alone as a title", () => {
    // Every segment generic: the tail is all the path has to offer.
    expect(nameFolder({ path: "Music", count: 12 })).toMatchObject({ title: "Music", sub: "12 tracks" });
  });

  it("keeps the full relative path for the spine's title and aria-label", () => {
    expect(nameFolder({ path: "Eyad/Downloads/Music", count: 3 }).full).toBe("Eyad/Downloads/Music");
  });
});

describe("nameFolders", () => {
  it("leaves distinct folders alone", () => {
    const named = nameFolders([
      { path: "Kitchen 2019", count: 300 },
      { path: "Eyad/Music", count: 40 },
      { path: "Omar/Downloads", count: 2 },
    ]);
    expect(named.get("Kitchen 2019")?.sub).toBe("300 tracks");
    expect(named.get("Eyad/Music")?.sub).toBe("Music");
    expect(named.get("Omar/Downloads")?.sub).toBe("Downloads");
  });

  it("separates two folders called Music under different parents", () => {
    const named = nameFolders([
      { path: "Eyad/Music", count: 40 },
      { path: "Omar/Music", count: 5 },
    ]);
    expect(named.get("Eyad/Music")).toMatchObject({ title: "Eyad", sub: "Music" });
    expect(named.get("Omar/Music")).toMatchObject({ title: "Omar", sub: "Music" });
  });

  it("grows line 2 one segment toward the picked folder when the pair collides", () => {
    const named = nameFolders([
      { path: "Eyad/Downloads/Music", count: 40 },
      { path: "Eyad/Backup/Music", count: 5 },
    ]);
    expect(named.get("Eyad/Downloads/Music")).toMatchObject({ title: "Eyad", sub: "Downloads/Music" });
    expect(named.get("Eyad/Backup/Music")).toMatchObject({ title: "Eyad", sub: "Backup/Music" });
  });

  it("grows all the way to the full path rather than printing the same two lines twice", () => {
    const named = nameFolders([
      { path: "a/Music", count: 1 },
      { path: "a/Music/Music", count: 2 },
    ]);
    const printed = [...named.values()].map((name) => `${name.title}\u0000${name.sub}`);
    expect(new Set(printed).size).toBe(printed.length);
  });
});
