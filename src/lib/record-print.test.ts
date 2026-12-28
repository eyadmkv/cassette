import { describe, expect, it } from "vitest";
import { recordPrint } from "./record-print";

describe("recordPrint", () => {
  it("prints what a Spotify album already printed", () => {
    expect(recordPrint({ albumType: "Album", release: "2019", totalTracks: 12 })).toBe("Album · 2019 · 12 tracks");
  });

  it("says how many tracks are on this computer when the album is also local", () => {
    expect(recordPrint({ totalTracks: 12, onThisComputer: 3 })).toBe("12 tracks · 3 on this computer");
  });

  it("does not say zero when the album is not local at all", () => {
    expect(recordPrint({ totalTracks: 12, onThisComputer: 0 })).toBe("12 tracks");
  });

  it("prints a folder tape as count and path tail", () => {
    expect(recordPrint({ folder: "Kitchen 2019", count: 300 })).toBe("300 tracks · Kitchen 2019");
  });

  it("counts one track in the singular", () => {
    expect(recordPrint({ totalTracks: 1 })).toBe("1 track");
  });

  it("prints nothing at all when there is nothing to say", () => {
    expect(recordPrint({})).toBe("");
  });
});
