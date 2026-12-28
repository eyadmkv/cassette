import { describe, expect, it } from "vitest";
import { activeLineIndex, followIndex, isSeek, positionAt, wordProgress } from "./clock";

describe("positionAt", () => {
  const anchor = { positionMs: 30_000, atMs: 1_000_000, speed: 1 };

  it("runs the clock on from where it was measured", () => {
    expect(positionAt(anchor, 1_000_000, 200_000)).toBe(30_000);
    expect(positionAt(anchor, 1_000_250, 200_000)).toBe(30_250);
    expect(positionAt(anchor, 1_001_000, 200_000)).toBe(31_000);
  });

  it("stops at the end of the track and never runs backwards", () => {
    expect(positionAt(anchor, 2_000_000, 200_000)).toBe(200_000);
    expect(positionAt(anchor, 999_000, 200_000)).toBe(30_000);
    expect(positionAt({ ...anchor, speed: 0 }, 1_500_000, 200_000)).toBe(30_000);
  });
});

describe("activeLineIndex", () => {
  const starts = [0, 4_000, 9_000, 15_000];

  it("picks the last line that has started", () => {
    expect(activeLineIndex(starts, 0)).toBe(0);
    expect(activeLineIndex(starts, 3_999)).toBe(0);
    expect(activeLineIndex(starts, 4_000)).toBe(1);
    expect(activeLineIndex(starts, 20_000)).toBe(3);
  });

  it("returns nothing before the first line or with no lines", () => {
    expect(activeLineIndex(starts, -1)).toBe(-1);
    expect(activeLineIndex([], 5_000)).toBe(-1);
    expect(activeLineIndex([5_000], 4_999)).toBe(-1);
  });
});

describe("followIndex", () => {
  const starts = [0, 4_000, 9_000, 15_000];

  it("moves to the next line before it lights up", () => {
    // 400ms before the next line starts, the panel is already heading for it.
    expect(followIndex(starts, 3_600)).toBe(1);
    expect(followIndex(starts, 3_599)).toBe(0);
    expect(followIndex(starts, 14_700)).toBe(3);
  });

  it("stays on the last line and before the first", () => {
    expect(followIndex(starts, 60_000)).toBe(3);
    expect(followIndex(starts, -500)).toBe(-1);
  });
});

describe("isSeek", () => {
  it("treats a large jump as a seek and ordinary running as not", () => {
    expect(isSeek(10_000, 10_016)).toBe(false);
    expect(isSeek(10_000, 10_500)).toBe(false);
    expect(isSeek(10_000, 10_501)).toBe(true);
    expect(isSeek(10_000, 4_000)).toBe(true);
  });
});

describe("wordProgress", () => {
  const word = { startMs: 10_000, endMs: 10_500 };

  it("runs from the word's start to its end", () => {
    expect(wordProgress(word, 9_000)).toBe(0);
    expect(wordProgress(word, 10_000)).toBe(0);
    expect(wordProgress(word, 10_250)).toBe(0.5);
    expect(wordProgress(word, 10_500)).toBe(1);
    expect(wordProgress(word, 12_000)).toBe(1);
  });

  it("treats a word with no length as done once it starts", () => {
    expect(wordProgress({ startMs: 5_000, endMs: 5_000 }, 4_999)).toBe(0);
    expect(wordProgress({ startMs: 5_000, endMs: 5_000 }, 5_000)).toBe(1);
  });
});
