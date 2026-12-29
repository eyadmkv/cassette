import { describe, expect, it } from "vitest";
import { sidecarIsTimed, sidecarResult } from "./provider";

const LRC = [
  "[00:12.00] the kettle goes on before the light",
  "[00:19.50] the tape is already turning",
  "[00:27.00] somebody laughs in the next room",
].join("\n");

const PLAIN = [
  "the kettle goes on before the light",
  "the tape is already turning",
].join("\n");

describe("the words beside a file", () => {
  it("reads a .lrc as timed lines", () => {
    const result = sidecarResult(LRC, "/music/01 take.lrc");
    expect(result?.format).toBe("lrc");
    expect(result?.lines.map((line) => line.startMs)).toEqual([12_000, 19_500, 27_000]);
    expect(result?.lines[0].text).toBe("the kettle goes on before the light");
    expect(result?.source).toBe("This file");
  });

  it("reads a plain file as words with no timing, rather than as nothing", () => {
    const result = sidecarResult(PLAIN, "/music/01 take.txt");
    expect(result?.format).toBe("plain");
    expect(result?.lines.length).toBe(2);
    expect(result?.lines.every((line) => line.startMs === 0)).toBe(true);
  });

  it("treats a .lrc with no timestamps in it as plain", () => {
    expect(sidecarIsTimed(PLAIN)).toBe(false);
    expect(sidecarResult(PLAIN, "/music/01 take.lrc")?.format).toBe("plain");
  });

  it("keeps the file's own timing, even where it does not match the song", () => {
    // A sheet written for a longer edit is still the right words: the panel follows the times the
    // file carries and stops at the end of the lines it has, rather than guessing a new timing.
    const late = "[09:30.00] a line long after this song ends";
    const result = sidecarResult(late, "/music/01 take.lrc");
    expect(result?.lines[0].startMs).toBe(570_000);
  });

  it("is nothing at all when the file holds no words", () => {
    expect(sidecarResult("   \n\n", "/music/01 take.txt")).toBeNull();
  });
});
