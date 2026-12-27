import { beforeEach, describe, expect, it, vi } from "vitest";
import { SpotifyApiError, type Api } from "./api";
import type { TokenSource } from "./auth";
import type { SdkState } from "./player";
import { createSpotifyEngine, HANDOVER_FAILED } from "./provider";

/** Rapid and overlapping presses, driven through the real Spotify engine. */

const sdk = vi.hoisted(() => ({
  ready: (() => undefined) as (id: string) => void,
  lost: (() => undefined) as () => void,
  state: null as unknown,
}));

vi.mock("./player", () => ({
  startSdkPlayer: async (handlers: { onReady: (id: string) => void; onNotReady: () => void }) => {

    sdk.ready = handlers.onReady;
    sdk.lost = handlers.onNotReady;
    return {
      connect: async () => undefined,
      disconnect: () => undefined,
      activate: async () => undefined,
      currentState: async () => sdk.state as SdkState | null,
    };
  },
}));

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function engineWith(playback: unknown = null) {
  const calls: string[] = [];
  const fail: Record<string, boolean> = {};

  let hold: Promise<void> | null = null;
  let release = () => {};
  const send = (method: string) => async (path: string) => {
    calls.push(`${method} ${path.split("?")[0]}`);
    if (method === "GET") return playback;
    await hold;
    if (fail[path.split("?")[0]]) throw new SpotifyApiError("No device.", "device", 404);
    return null;
  };
  const api = {
    get: send("GET"),
    put: send("PUT"),
    post: send("POST"),
    limitedForMs: () => 0,
  } as unknown as Api;
  const built = createSpotifyEngine({

    tokens: {} as TokenSource,
    api,
    timings: { transferDelayMs: 1, settleMs: 20 },
  });
  await built.engine.start();
  sdk.ready("dev-1");
  await tick();
  calls.length = 0;
  return {
    ...built,
    calls,
    fail,
    holdRequests() {
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });

    },
    release: () => release(),
    sent: () => calls.filter((call) => !call.startsWith("GET")),
  };
}

beforeEach(() => {
  sdk.state = null;
  vi.stubGlobal("window", {
    setInterval: () => 0,
    clearInterval: () => undefined,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  });
});


describe("rapid and overlapping commands", () => {
  it("starts one transfer for repeated Play here presses", async () => {
    const app = await engineWith({ device: { id: "p", name: "Phone" }, is_playing: true });
    app.holdRequests();
    const presses = [app.engine.playHere(), app.engine.playHere(), app.engine.playHere()];
    await tick();
    expect(app.sent()).toEqual(["PUT /me/player"]);
    void Promise.allSettled(presses);
    await app.dispose();
  });

  it("does not repeat transfers for presses waiting behind a failed handover", async () => {
    const app = await engineWith();
    app.fail["/me/player/next"] = true;
    const results = await Promise.allSettled([app.engine.next(), app.engine.next(), app.engine.pause()]);


    expect(results.map((r) => r.status === "rejected" && r.reason.message)).toEqual([
      HANDOVER_FAILED,
      HANDOVER_FAILED,
      HANDOVER_FAILED,
    ]);
    expect(app.sent().filter((call) => call === "PUT /me/player")).toHaveLength(2);
    expect(app.sent()).not.toContain("PUT /me/player/pause");
  });

  it("drops waiting presses when the device disappears", async () => {
    const app = await engineWith();
    app.holdRequests();
    const first = app.engine.next();
    const second = app.engine.pause();
    const dropped = expect(second).rejects.toThrow(/lost its connection/);
    await tick();

    sdk.lost();
    app.release();
    await first;
    await dropped;
    expect(app.sent()).toEqual(["POST /me/player/next"]);
  });

  it("settles on the SDK's state after a burst", async () => {
    const app = await engineWith();
    sdk.state = { paused: true, position: 7000, duration: 9000 };
    await app.engine.play();
    await tick(40);
    expect(await app.engine.getSnapshot()).toMatchObject({
      playing: false,
      positionMs: 7000,
      pending: false,

    });
  });

  it("asks Spotify, not the SDK, after a failed command", async () => {
    const app = await engineWith();
    sdk.state = { paused: true, position: 0, duration: 1 };
    app.fail["/me/player/pause"] = true;
    await expect(app.engine.pause()).rejects.toThrow(HANDOVER_FAILED);
    app.calls.length = 0;
    await tick(40);
    expect(app.calls).toEqual(["GET /me/player"]);
  });

  it("reads another device's real track after commanding it", async () => {
    const app = await engineWith({
      device: { id: "p", name: "Phone" },

      is_playing: false,
      item: { uri: "spotify:track:2", name: "Two", duration_ms: 5000 },
    });
    await app.engine.next();
    app.calls.length = 0;
    await tick(40);
    expect(app.calls).toEqual(["GET /me/player"]);
    expect(await app.engine.getSnapshot()).toMatchObject({ playing: false, track: { title: "Two" } });
  });
});
