import { describe, expect, it } from "vitest";
import { titleFontSize } from "./label-fit";

describe("label title size", () => {
  it("keeps a short title large", () => {
    expect(titleFontSize("Night Buses")).toBe(28);
    expect(titleFontSize("a".repeat(34))).toBe(28);
  });

  it("steps down for a longer title instead of clipping it", () => {
    expect(titleFontSize("a".repeat(35))).toBe(21);
    expect(titleFontSize("a".repeat(60))).toBe(21);
    expect(titleFontSize("a".repeat(61))).toBe(17);
  });

  it("never grows with length", () => {

    let previous = 0;
    for (let length = 1; length <= 120; length += 1) {
      const size = titleFontSize("a".repeat(length));
      expect(size).toBeLessThanOrEqual(previous === 0 ? 28 : previous);
      previous = size;
    }
  });
});
