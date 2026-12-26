import { afterEach, describe, expect, it, vi } from "vitest";
import { createUpdater, isNewer, progressPercent, type UpdateBackend, type UpdateHandle } from "./update";

afterEach(() => {
  vi.useRealTimers();
});

const handle = (version: string, onDownload?: (emit: (event: unknown) => void) => void): UpdateHandle => ({
  version,
  notes: `What changed in ${version}`,
  downloadAndInstall: async (onEvent) => {
    onDownload?.((event) => onEvent(event as never));
  },
});

function backend(found: UpdateHandle | null, current = "0.1.0") {
  return {
    currentVersion: vi.fn(async () => current),
    check: vi.fn(async () => found),
    relaunch: vi.fn(async () => undefined),
  } as unknown as UpdateBackend & { check: ReturnType<typeof vi.fn>; relaunch: ReturnType<typeof vi.fn> };
}

describe("version comparison", () => {
  it("knows a newer version from an older one", () => {
    expect(isNewer("0.1.1", "0.1.0")).toBe(true);
    expect(isNewer("v0.2.0", "0.1.9")).toBe(true);
    expect(isNewer("1.0.0", "0.9.9")).toBe(true);
    expect(isNewer("0.1.0", "0.1.0")).toBe(false);
    expect(isNewer("0.1.0", "0.1.1")).toBe(false);
  });
});

describe("download progress", () => {
  it("is a percentage when the size is known, and nothing when it is not", () => {
    expect(progressPercent(50, 200)).toBe(25);
    expect(progressPercent(500, 200)).toBe(100);
    expect(progressPercent(50, undefined)).toBeUndefined();
    expect(progressPercent(50, 0)).toBeUndefined();
  });
});

describe("the updater", () => {
  it("reports an available version without installing it", async () => {
    const found = handle("0.1.1");
    const install = vi.fn(found.downloadAndInstall);
    const state = await createUpdater(backend({ ...found, downloadAndInstall: install })).check();
    expect(state.phase).toBe("available");
    expect(state.version).toBe("0.1.1");
    expect(install).not.toHaveBeenCalled();
  });

  it("says it is current when there is nothing to install", async () => {
    const state = await createUpdater(backend(null, "0.1.1")).check();
    expect(state).toEqual({ phase: "current", version: "0.1.1" });
  });

  it("reports progress and ends ready, and never restarts on its own", async () => {
    const found = handle("0.1.1", (emit) => {
      emit({ event: "Started", data: { contentLength: 100 } });
      emit({ event: "Progress", data: { chunkLength: 50, contentLength: 100 } });
      emit({ event: "Finished" });
    });
    const api = backend(found);
    const states: string[] = [];
    const updater = createUpdater(api, { onState: (state) => states.push(state.phase) });
    await updater.check();
    const state = await updater.install();
    expect(state.phase).toBe("ready");
    expect(states).toContain("downloading");
    expect(api.relaunch).not.toHaveBeenCalled();
    await updater.restart();
    expect(api.relaunch).toHaveBeenCalledTimes(1);
  });

  it("will not restart before an update is ready", async () => {
    const api = backend(handle("0.1.1"));
    const updater = createUpdater(api);
    await updater.check();
    await updater.restart();
    expect(api.relaunch).not.toHaveBeenCalled();
  });

  it("stays quiet when a launch check fails", async () => {
    const api = backend(null);
    (api.check as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("offline"));
    const updater = createUpdater(api);
    const state = await updater.check({ quiet: true });
    expect(state.phase).toBe("idle");
  });

  it("explains a failure the listener asked for", async () => {
    const api = backend(null);
    (api.check as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("offline"));
    const state = await createUpdater(api).check();
    expect(state.phase).toBe("error");
    expect(state.message).toMatch(/offline/);
  });

  it("checks on launch, again on the interval, and stops once an update is offered", async () => {
    vi.useFakeTimers();
    const api = backend(null);
    const check = api.check as unknown as ReturnType<typeof vi.fn>;
    check.mockResolvedValueOnce(null).mockResolvedValueOnce(handle("0.1.1"));
    const updater = createUpdater(api, { intervalMs: 1_000 });
    updater.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(check).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(check).toHaveBeenCalledTimes(2);
    expect(updater.state().phase).toBe("available");

    // An offered update is waiting for them, so there is nothing more to look for.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(check).toHaveBeenCalledTimes(2);
    updater.stop();
  });
});
