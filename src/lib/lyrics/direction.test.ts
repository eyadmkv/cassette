import { describe, expect, it } from "vitest";
import { lineDirection } from "./direction";

describe("which way a lyric line reads", () => {
  it("reads an Arabic line right to left", () => {
    expect(lineDirection("الدنيا مش فاكراك")).toBe("rtl");
  });

  it("reads an Arabic line that opens with a number right to left", () => {
    // dir="auto" takes the first strong character and would lay this out left to right.
    expect(lineDirection("3 مرات وبعدين")).toBe("rtl");
  });

  it("reads an Arabic line that opens with a Latin word right to left", () => {
    expect(lineDirection("Ya Layl وطول الليل")).toBe("rtl");
  });

  it("reads an Arabic line that opens with a bracket right to left", () => {
    expect(lineDirection("(صوت)")).toBe("rtl");
  });

  it("leaves a Latin line left to right, including a translated one", () => {
    expect(lineDirection("The kettle goes on before the light")).toBe("ltr");
    // A translation under an Arabic lead decides for itself rather than inheriting.
    expect(lineDirection("Ya Layl means oh night")).toBe("ltr");
  });

  it("has no opinion about a line with no letters in it", () => {
    expect(lineDirection("3 4 5")).toBeNull();
    expect(lineDirection("—— ——")).toBeNull();
    expect(lineDirection("")).toBeNull();
  });

  it("leans right to left when the two are equal", () => {
    // Two letters each way: a line that is half Arabic is a line somebody wrote in Arabic.
    expect(lineDirection("اب cd")).toBe("rtl");
  });
});
