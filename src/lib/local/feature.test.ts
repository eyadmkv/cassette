import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

// The folder is never asked about while the feature is off: a stale index on disk must not put
// tapes on a shelf that is not offering them.
const readAlbums = vi.fn(async () => {
  throw new Error("the local folder was asked about while the feature was off");
});
vi.mock("./client", () => ({ readAlbums: () => readAlbums() }));

const { readAllLocalAlbums } = await import("./library");
const { LOCAL_LIBRARY_ENABLED, localLibraryEnabled } = await import("./feature");

describe("the local library when a build switches it off", () => {
  // A build with no answer for the flag is off: that is what the app's own build said until
  // 0.14.0, and it is what the tests run under.
  it("reads off when the build says nothing", () => {
    expect(LOCAL_LIBRARY_ENABLED).toBe(false);
    expect(localLibraryEnabled()).toBe(false);
  });

  it("reads no albums and asks the folder nothing", async () => {
    await expect(readAllLocalAlbums()).resolves.toEqual([]);
    expect(readAlbums).not.toHaveBeenCalled();
  });

  it("is on in the build that ships, and the harness agrees with it", () => {
    // The flag is only worth having if the two builds answer deliberately, so both answers are
    // read out of the configs rather than assumed.
    const app = readFileSync(new URL("../../../vite.config.ts", import.meta.url), "utf8");
    const harness = readFileSync(new URL("../../../scripts/ui-shots/vite.config.mjs", import.meta.url), "utf8");
    expect(app).toMatch(/__LOCAL_LIBRARY__:\s*"true"/);
    expect(harness).toMatch(/__LOCAL_LIBRARY__:\s*"true"/);
  });
});
