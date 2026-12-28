import { describe, expect, it } from "vitest";
import { artWindow, faceFloor, MAX_WIDTH, MIN_WIDTH, rackLayout, tapeWidth } from "./wall";

describe("the square window", () => {
  it("is as wide as the face allows and no taller than it is wide", () => {
    expect(artWindow(111)).toBe(97);
    expect(artWindow(MIN_WIDTH)).toBe(86);
    expect(artWindow(MAX_WIDTH)).toBe(108);
  });

  it("sets a floor under the face: the window, a label band, and the face's own margins", () => {
    // 7 above, the square, a 34px label band, 5 at the foot.
    expect(faceFloor(100)).toBe(132);
    expect(faceFloor(122)).toBe(154);
  });

  it("never lets a tape stand shorter than its own cover", () => {
    // A window short enough that the row height rule alone would have chosen the old 132.
    const layout = rackLayout(["a", "b", "c"], 900, 200, () => MAX_WIDTH);
    expect(layout.tapeHeight).toBeGreaterThanOrEqual(faceFloor(MAX_WIDTH));
  });

  it("still lets a tall window make taller tapes than the floor", () => {
    const layout = rackLayout(["a"], 900, 900, () => MIN_WIDTH);
    expect(layout.tapeHeight).toBeGreaterThan(faceFloor(MIN_WIDTH));
  });

  it("keeps a narrow tape's floor at the height the shelf already had", () => {
    expect(faceFloor(MIN_WIDTH)).toBe(132);
    expect(tapeWidth("a", 1)).toBeGreaterThanOrEqual(MIN_WIDTH);
  });
});
