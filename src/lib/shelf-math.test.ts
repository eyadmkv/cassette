import { describe, expect, it } from "vitest";
import { mixColour, toLch } from "./oklch";
import { MAX_PITCH, packRows, restoreFocusIndex, visibleRange } from "./wall";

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

  it("varies case width from 100 to 122 with stable gap and depth variation", () => {
    const [first] = packRows(ids, 4000);
    expect(first.length).toBeGreaterThanOrEqual(20);
    expect(first.every((tape) => tape.width >= 100 && tape.width <= 122)).toBe(true);
    expect(new Set(first.map((tape) => tape.width)).size).toBeGreaterThan(6);
    expect(first.some((tape) => tape.depth < 0)).toBe(true);
    expect(first.some((tape) => tape.depth > 0)).toBe(true);
    expect(packRows(ids, 4000)[0]).toEqual(first);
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

  it("leaves uneven gaps and does not reshuffle when a page is added", () => {
    const [first] = packRows(ids, 600);

    const gaps = first.slice(1).map((tape, i) => tape.x - first[i].x - first[i].width);
    expect(new Set(gaps).size).toBeGreaterThan(2);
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
