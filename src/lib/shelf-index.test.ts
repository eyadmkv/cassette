import { describe, expect, it } from "vitest";
import {
  appendLetterIndex,
  appendShelfQuery,
  findShelfPrefix,
  firstShelfLetter,
  letterAvailability,
  nextShelfLetter,
  SHELF_HOLD_DELAY_MS,
  SHELF_HOLD_REPEAT_MS,
  SHELF_LETTERS,
  SHELF_QUERY_IDLE_MS,
} from "./shelf-index";

describe("shelf letter index", () => {
  it("keeps the hash bucket and all A–Z controls in order", () => {
    expect(SHELF_LETTERS.join("")).toBe("#ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  });

  it("counts normalized title initials and keeps the first collection position", () => {
    const albums = [
      { name: "! Álbum uno" },
      { name: "Another" },
      { name: "Blue" },
      { name: "a-side" },
      { name: "2020" },
    ];
    const firstPage = appendLetterIndex({}, albums.slice(0, 2), 0);
    const complete = appendLetterIndex(firstPage, albums.slice(2), 2);
    expect(complete["#"]).toEqual({ count: 2, firstIndex: 0 });
    expect(complete.A).toEqual({ count: 2, firstIndex: 1 });
    expect(complete.B).toEqual({ count: 1, firstIndex: 2 });
    expect(complete.C).toBeUndefined();
    // A title that opens with a digit or a symbol is filed in the hash bucket, not dropped.
    expect(firstShelfLetter("… 4 Études")).toBe("#");
    expect(firstShelfLetter("123")).toBe("#");
  });

  it("distinguishes an empty letter from one not yet scanned", () => {
    expect(letterAvailability({}, "indexing", "Q")).toBe("unknown");
    expect(letterAvailability({}, "partial", "Q")).toBe("unknown");
    expect(letterAvailability({}, "complete", "Q")).toBe("empty");
    expect(letterAvailability({ Q: { count: 1, firstIndex: 3 } }, "indexing", "Q")).toBe("match");
  });

  it("refines a letter query only within the idle window", () => {
    expect(appendShelfQuery("M", "a", 1000, 2199)).toBe("MA");
    expect(appendShelfQuery("M", "a", 1000, 2201)).toBe("A");
    expect(SHELF_QUERY_IDLE_MS).toBe(1200);
    expect(SHELF_HOLD_DELAY_MS).toBe(400);
    expect(SHELF_HOLD_REPEAT_MS).toBe(120);
  });

  it("skips known-empty letters but does not mistake unknown letters for empty", () => {
    const index = { A: { count: 2, firstIndex: 0 }, C: { count: 1, firstIndex: 3 } };
    expect(nextShelfLetter(index, "complete", "A", 1)).toBe("C");
    expect(nextShelfLetter(index, "indexing", "A", 1)).toBe("B");
  });

  it("matches a typed prefix exactly after case, punctuation and accent normalization", () => {
    const albums = [
      { name: "Música sin fin" },
      { name: "Music from the Sea" },
      { name: "Moon River" },
      { name: "Noon" },
    ];
    expect(findShelfPrefix(albums, "mu")).toBe(0);
    expect(findShelfPrefix(albums, "MUSI")).toBe(0);
    expect(findShelfPrefix(albums, "mo")).toBe(2);
    expect(findShelfPrefix(albums, "z")).toBe(-1);
    expect(findShelfPrefix(albums, "")).toBe(-1);
  });
});
