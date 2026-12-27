import { describe, expect, it } from "vitest";
import { mixColour, toLch } from "./oklch";
import { packRows } from "./wall";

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

  it("uses broad cases with stable, small width and depth variation", () => {
    const [first] = packRows(ids, 1286);
    expect(first.length).toBeGreaterThanOrEqual(9);
    expect(first.map((tape) => tape.width).every((width) => width >= 100 && width <= 122)).toBe(true);
    expect(new Set(first.map((tape) => tape.width)).size).toBeGreaterThan(1);
    expect(first.some((tape) => tape.depth < 0)).toBe(true);
    expect(first.some((tape) => tape.depth > 0)).toBe(true);
    expect(packRows(ids, 1286)[0]).toEqual(first);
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
