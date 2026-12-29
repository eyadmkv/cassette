import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tapeCount, tapeCountLabel } from "./tape-count";

describe("what the tape's head is told", () => {
  it("passes the collection's real size, not the number of loaded rows", () => {
    // The page the Liked songs screen holds: 40 rows loaded out of 812, with a next page.
    expect(tapeCount({ total: 812, next: 40 }, 40)).toEqual({ count: 40, total: 812, more: true });
  });

  it("passes no size when Spotify sent none, and still knows it is partial", () => {
    expect(tapeCount({ total: undefined, next: 40 }, 40)).toEqual({ count: 40, total: null, more: true });
  });

  it("knows when the collection is complete", () => {
    expect(tapeCount({ total: 812, next: null }, 812)).toEqual({ count: 812, total: 812, more: false });
  });

  it("refuses a total that cannot be a collection size", () => {
    expect(tapeCount({ total: 0, next: null }, 0).total).toBeNull();
    expect(tapeCount({ total: Number.NaN, next: null }, 3).total).toBeNull();
    expect(tapeCount(null, 0)).toEqual({ count: 0, total: null, more: false });
  });
});

describe("what the tape's label says", () => {
  it("says the collection size when there is one", () => {
    expect(tapeCountLabel(40, 812, true)).toBe("40 of 812 songs");
  });

  it("says the whole number once everything has loaded", () => {
    expect(tapeCountLabel(812, 812, false)).toBe("812 songs");
  });

  it("says how far it has got when Spotify sent no size but there is more", () => {
    // The honest fallback: a partial list must not pass itself off as the whole collection.
    expect(tapeCountLabel(40, null, true)).toBe("40 songs so far");
  });

  it("says nothing extra when the list really is everything", () => {
    expect(tapeCountLabel(40, null, false)).toBe("40 songs");
  });

  it("counts one song in the singular", () => {
    expect(tapeCountLabel(1, null, false)).toBe("1 song");
    expect(tapeCountLabel(1, 2, true)).toBe("1 of 2 songs");
  });

  it("shows what the old prop could never show, and why it could not", () => {
    const page = { total: 812, next: 40 as number | null };
    const tape = tapeCount(page, 40);
    expect(tapeCountLabel(tape.count, tape.total, tape.more)).toBe("40 of 812 songs");
    // What Browse used to pass: `next === null ? null : undefined`, which is never a number, so
    // the "of 812" half of the label was unreachable.
    const legacyTotal = page.next === null ? null : undefined;
    expect(typeof legacyTotal).not.toBe("number");
  });
});

describe("the screens that print the count", () => {
  // The rule above is tested against the numbers. This is about the wiring, which no test can
  // reach without a component harness: the same fault landed twice, once on the tape at the head
  // of Liked songs and once in the panel beside it, because each site derived its own numbers.
  // So the guard is on the sources themselves, and it fails on the shape rather than the value.
  const source = (name: string) =>
    readFileSync(new URL(`../../src/${name}`, import.meta.url), "utf8");

  it("never hands a screen a total that cannot be a number", () => {
    for (const file of ["Browse.tsx", "LikedDetail.tsx"]) {
      expect(source(file)).not.toContain("next === null ? null : undefined");
    }
  });

  it("prints the count from the one rule rather than a second copy of it", () => {
    expect(source("LikedDetail.tsx")).toContain("tapeCountLabel(");
  });
});
