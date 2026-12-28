import { describe, expect, it } from "vitest";
import { drawableCovers, hasFailed, markFailed } from "./artwork";

describe("a picture that did not load", () => {
  it("is remembered once, however many times it fails", () => {
    const failed = markFailed([], "https://i.scdn.co/a.jpg");
    expect(markFailed(failed, "https://i.scdn.co/a.jpg")).toEqual(["https://i.scdn.co/a.jpg"]);
  });

  it("does not make a different picture fail with it", () => {
    const failed = markFailed([], "https://i.scdn.co/a.jpg");
    expect(hasFailed(failed, "https://i.scdn.co/b.jpg")).toBe(false);
    expect(hasFailed(failed, undefined)).toBe(false);
    expect(hasFailed(failed, "https://i.scdn.co/a.jpg")).toBe(true);
  });
});

describe("what the deck draws", () => {
  it("drops the cover that failed and keeps the one that loaded", () => {
    const covers = ["https://i.scdn.co/old.jpg", "https://i.scdn.co/new.jpg"];
    expect(drawableCovers(covers, [], "https://i.scdn.co/new.jpg")).toEqual(covers);
    expect(drawableCovers(covers, ["https://i.scdn.co/new.jpg"], "https://i.scdn.co/new.jpg")).toEqual([
      "https://i.scdn.co/old.jpg",
    ]);
  });

  it("draws nothing at all when the track has no cover of its own", () => {
    expect(drawableCovers(["https://i.scdn.co/old.jpg", undefined], [], undefined)).toEqual([]);
  });

  it("draws nothing once every cover has failed", () => {
    const covers = ["https://i.scdn.co/old.jpg", "https://i.scdn.co/new.jpg"];
    expect(drawableCovers(covers, covers, "https://i.scdn.co/new.jpg")).toEqual([]);
  });
});
