import { describe, expect, it } from "vitest";
import { mixColour, toLch } from "./oklch";
import { GAP, MAX_PITCH, packRows, restoreFocusIndex, tapeWidth, visibleRange } from "./wall";

describe("restoreFocusIndex", () => {
  it("follows the same album when the loaded order changes", () => {
    expect(restoreFocusIndex(["album-c", "album-a", "album-b"], { id: "album-b", index: 0 })).toBe(2);
  });

  it("keeps a paged target's position until the page containing it loads", () => {
    const firstPage = Array.from({ length: 50 }, (_, index) => `album-${index}`);
    const saved = { id: "album-60", index: 60 };
    expect(restoreFocusIndex(firstPage, saved)).toBe(49);
    expect(restoreFocusIndex([...firstPage, ...Array.from({ length: 20 }, (_, index) => `album-${index + 50}`)], saved)).toBe(60);
  });

  it("clamps a missing or stale position safely", () => {
    expect(restoreFocusIndex(["one", "two"], { id: "deleted", index: 9 })).toBe(1);
    expect(restoreFocusIndex([], { id: "deleted", index: 9 })).toBe(0);
    expect(restoreFocusIndex(["one"], { index: -2 })).toBe(0);
  });
});

describe("tapeWidth for albums", () => {
  // The album shelf's widths come from these numbers, so they are pinned: a change made for
  // another kind of tape cannot move an album without a test saying so.
  it("spreads one track to twenty-five across 100 to 122", () => {
    expect(tapeWidth("album-1", 1)).toBe(100);
    expect(tapeWidth("album-1", 25)).toBe(122);
    expect(tapeWidth("album-1", 12)).toBe(110);
    expect(tapeWidth("album-1", 40)).toBe(122);
    expect(tapeWidth("album-1", 0)).toBe(tapeWidth("album-1", undefined));
  });
});

describe("packRows", () => {
  const ids = Array.from({ length: 200 }, (_, i) => `album-${i}`);

  it("places every tape once and inside the plank", () => {
    const rows = packRows(ids, 600);
    expect(rows.flat().map((tape) => tape.index)).toEqual(ids.map((_, i) => i));
    for (const tape of rows.flat()) {
      expect(tape.x).toBeGreaterThanOrEqual(12);
      expect(tape.x + tape.width).toBeLessThanOrEqual(588);
    }
  });

  it("varies case width from 100 to 122 with depth and lean variation", () => {
    const [first] = packRows(ids, 4000);
    expect(first.length).toBeGreaterThanOrEqual(20);
    expect(first.every((tape) => tape.width >= 100 && tape.width <= 122)).toBe(true);
    expect(new Set(first.map((tape) => tape.width)).size).toBeGreaterThan(6);
    expect(first.some((tape) => tape.depth < 0)).toBe(true);
    expect(first.some((tape) => tape.depth > 0)).toBe(true);
    expect(packRows(ids, 4000)[0]).toEqual(first);
  });

  it("leaves exactly one gap between every pair of tapes", () => {
    const [first] = packRows(ids, 4000);
    const gaps = first.slice(1).map((tape, index) => tape.x - first[index].x - first[index].width);
    expect(new Set(gaps)).toEqual(new Set([GAP]));
  });

  it("widens a tape with its track count and stops at both ends", () => {
    const id = "album-7";
    const single = tapeWidth(id, 1);
    const middle = tapeWidth(id, 13);
    const long = tapeWidth(id, 25);
    expect(single).toBe(100);
    expect(long).toBe(122);
    expect(middle).toBeGreaterThan(single);
    expect(middle).toBeLessThan(long);
    expect(tapeWidth(id, 40)).toBe(122);
    expect(tapeWidth(id, 2)).toBeGreaterThan(single);
  });

  it("keeps a tape's own width until its track count is known", () => {
    const unknown = tapeWidth("album-7");
    expect(unknown).toBeGreaterThanOrEqual(100);
    expect(unknown).toBeLessThanOrEqual(122);
    expect(tapeWidth("album-7", null)).toBe(unknown);
    expect(tapeWidth("album-7", 0)).toBe(unknown);
    expect(tapeWidth("album-7", Number.NaN)).toBe(unknown);
  });

  it("takes the width a caller supplies for a known track count", () => {
    const known = (id: string) => tapeWidth(id, 13);
    const rows = packRows(["a", "b", "c"], 1000, known);
    expect(rows[0].map((tape) => tape.width)).toEqual(["a", "b", "c"].map(known));
  });

  it("keeps a whole rack on one row without a fixed column to close", () => {
    // The shelf packs tapes at their own width, so the row is sized by the widest case and gap.
    for (const count of [1, 9, 40, 200]) {
      const row = packRows(ids.slice(0, count), count * MAX_PITCH + 24)[0];
      expect(row).toHaveLength(count);
      expect(row.every((tape) => tape.width >= 100 && tape.width <= 122)).toBe(true);
    }
  });

  it("finds a small mounted slice inside a multi-thousand-tape rack", () => {
    const manyIds = Array.from({ length: 5000 }, (_, index) => `large-${index}`);
    const placements = packRows(manyIds, manyIds.length * 160 + 24)[0];
    const range = visibleRange(placements, 50000, 50800);
    expect(range.end - range.start).toBeLessThan(20);
    expect(placements[range.start].x + placements[range.start].width).toBeGreaterThanOrEqual(50000);
    expect(placements[range.end - 1].x).toBeLessThanOrEqual(50800);
  });

  it("does not reshuffle when a page is added", () => {
    const [first] = packRows(ids, 600);
    expect(packRows(ids.slice(0, 50), 600)[0]).toEqual(first);
  });
});

describe("mixColour", () => {
  it("keeps its ends and stays coloured half way", () => {
    expect(mixColour("#c8321f", "#1f8fc8", 0)).toBe("#c8321f");
    expect(mixColour("#c8321f", "#1f8fc8", 1)).toBe("#1f8fc8");
    const chroma = toLch(mixColour("#c8321f", "#1f8fc8", 0.5))[1];
    expect(chroma).toBeGreaterThan(0.1);
  });
});
