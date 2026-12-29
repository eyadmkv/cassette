import { describe, expect, it, vi } from "vitest";

// The folder is never asked about while the feature is off: a stale index on disk must not put
// tapes on a shelf that is not offering them.
const readAlbums = vi.fn(async () => {
  throw new Error("the local folder was asked about while the feature was off");
});
vi.mock("./client", () => ({ readAlbums: () => readAlbums() }));

const { readAllLocalAlbums } = await import("./library");
const { LOCAL_LIBRARY_ENABLED, localLibraryEnabled } = await import("./feature");

describe("the local library while it is switched off", () => {
  it("ships off", () => {
    expect(LOCAL_LIBRARY_ENABLED).toBe(false);
    expect(localLibraryEnabled()).toBe(false);
  });

  it("reads no albums and asks the folder nothing", async () => {
    await expect(readAllLocalAlbums()).resolves.toEqual([]);
    expect(readAlbums).not.toHaveBeenCalled();
  });
});
