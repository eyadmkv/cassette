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

  it("is off in the build that ships, and the harness shoots that build", () => {
    // The flag is only worth having if the build answers deliberately, so both answers are read
    // out of the configs rather than assumed. The harness answers the same way as the app: a still
    // of a feature the shipped build hides is a still of a configuration nobody runs.
    const app = readFileSync(new URL("../../../vite.config.ts", import.meta.url), "utf8");
    const harness = readFileSync(new URL("../../../scripts/ui-shots/vite.config.mjs", import.meta.url), "utf8");
    expect(app).toMatch(/__LOCAL_LIBRARY__:\s*"false"/);
    expect(harness).toMatch(/__LOCAL_LIBRARY__:\s*"false"/);
  });

  it("says the same thing in the half that grants the folder to the player", () => {
    // The asset protocol scope is granted from Rust, and a grant is not something a screen can take
    // back. A build whose two halves disagree is a shelf of tapes whose files the player cannot
    // open, so the disagreement is a red test rather than a bug report.
    const rust = readFileSync(new URL("../../../src-tauri/src/local.rs", import.meta.url), "utf8");
    expect(rust).toMatch(/LOCAL_LIBRARY_ENABLED: bool = false/);
  });
});
