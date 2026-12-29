import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { SpotifyApiError } from "./api";
import type { TokenSource } from "./auth";
import type { SdkState } from "./player";
import { INITIAL_VOLUME, shouldOfferPlayHere, type PlaybackSnapshot } from "../playback";
import { positionAt } from "../lyrics/clock";

/**
 * These drive the real provider with the SDK and the network stubbed. The bugs they
 * cover are all sequencing bugs, so they are about what is sent, in what order, and
 * how long the app is willing to wait between two of those sends.
 */

const player = vi.hoisted(() => ({
  handlers: null as null | {
    onReady: (deviceId: string) => void;
    onNotReady: () => void;
    onState: (state: SdkState | null) => void;
    onError: (kind: string, detail: string) => void;
  },
  handles: [] as { disconnect: () => void }[],
  startCalls: 0,
  /** What the player reports for its own volume. */
  sdkVolume: 0.8,
  /** What the player answers when the engine reconciles against its own state. */
  currentState: null as SdkState | null,
  gate: null as Promise<void> | null,
  /** Whether the ready event has fired; the player will not answer volume before it. */
  ready: false,
  /** Whether getVolume refuses outright. */
  volumeFails: false,
  /** The callbacks the engine handed to setInterval, in the order it started them. */
  intervals: [] as (() => void)[],
}));

vi.mock("./player", () => ({
  startSdkPlayer: vi.fn(async (handlers: unknown) => {
    player.startCalls += 1;
    player.handlers = handlers as typeof player.handlers;
    const handle = {
      connect: async () => {},
      disconnect: vi.fn(),
      activate: async () => {},
      currentState: async () => player.currentState,
      getVolume: async () => {
        if (player.volumeFails || !player.ready) throw new Error("player not ready");
        return player.sdkVolume;
      },
    };
    player.handles.push(handle);
    if (player.gate) await player.gate;
    return handle;
  }),
}));

type Call = { method: string; path: string; body?: unknown };
type Step =
  | { value?: unknown }
  | { error: unknown }
  | { run: (signal?: AbortSignal) => Promise<unknown> };

function createFakeApi() {
  const calls: Call[] = [];
  const steps: Record<string, Step[]> = {};
  const plan = (key: string, ...items: Step[]) => {
    steps[key] = [...(steps[key] ?? []), ...items];
  };
  const run = (method: string) => async (path: string, body?: unknown, signal?: AbortSignal) => {
    calls.push({ method, path, body });
    const step = steps[`${method} ${path.split("?")[0]}`]?.shift() ?? { value: null };
    if ("error" in step) throw step.error;
    if ("run" in step) return step.run(signal);
    return step.value ?? null;
  };
  return {
    api: {
      get: run("GET"),
      put: run("PUT"),
      post: run("POST"),
      delete: run("DELETE"),
      limitedForMs: () => 0,
    } as unknown as Api,
    calls,
    plan,
  };
}

const tokens = {
  get: async () => "token",
  restore: async () => true,
  forget: async () => undefined,
} as unknown as TokenSource;

const deviceError = () =>
  new SpotifyApiError("Spotify has not made Cassette the active device yet.", "device", 404);

const playing = (uri: string, name: string): SdkState => ({
  paused: false,
  position: 1000,
  duration: 200_000,
  track_window: { current_track: { uri, name, duration_ms: 200_000 } },
});

const pausedOn = (uri: string, name: string): SdkState => ({
  ...playing(uri, name),
  paused: true,
  position: 0,
});

const realSetTimeout = globalThis.setTimeout;

beforeEach(() => {
  player.handlers = null;
  player.handles = [];
  player.startCalls = 0;
  player.gate = null;
  player.sdkVolume = 0.8;
  player.currentState = null;
  player.ready = false;
  player.volumeFails = false;
  player.intervals = [];
  vi.stubGlobal("window", {
    setInterval: (fn: () => void) => {
      player.intervals.push(fn);
      return 0;
    },
    clearInterval: () => undefined,
    setTimeout: (fn: () => void, ms: number) => realSetTimeout(fn, ms),
    clearTimeout: (id: number) => globalThis.clearTimeout(id),
  });
});

function fireReady(deviceId = "dev-1") {
  player.ready = true;
  player.handlers?.onReady(deviceId);
}

async function ready(commandTimeoutMs = 15_000) {
  const { createSpotifyEngine } = await import("./provider");
  const fake = createFakeApi();
  const built = createSpotifyEngine({
    tokens,
    api: fake.api,
    timings: {
      readyTimeoutMs: 500,
      transferTries: 2,
      transferDelayMs: 1,
      skipWatchMs: 2_500,
      commandTimeoutMs,
    },
  });
  await built.engine.start();
  fireReady();
  await built.refreshNow();
  return { built, ...fake };
}

describe("engine connection state", () => {
  it("starts signed out until the player is explicitly started", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    const built = createSpotifyEngine({ tokens, api: fake.api });

    expect((await built.engine.getSnapshot()).connection).toBe("signed-out");
    expect(player.startCalls).toBe(0);
  });
});

describe("the playback command coordinator", () => {
  it("targets Spotify's active Cassette ID when it differs from the SDK ID", async () => {
    const { built, calls, plan } = await ready();
    plan("GET /me/player", {
      value: { device: { id: "api-cassette-id", name: "Cassette" }, is_playing: true },
    });

    await built.engine.pause();

    expect(
      calls.find((call) => call.method === "PUT" && call.path.startsWith("/me/player/pause"))?.path,
    ).toBe("/me/player/pause?device_id=api-cassette-id");
    expect(await built.engine.getSnapshot()).toMatchObject({
      activeDevice: { name: "Cassette", isLocal: true },
    });
  });

  it("does not fall back to the SDK ID while another device is active", async () => {
    const { built, calls, plan } = await ready();
    plan("GET /me/player", {
      value: { device: { id: "phone-api-id", name: "Phone" }, is_playing: true },
    });

    await built.engine.pause();

    expect(
      calls.find((call) => call.method === "PUT" && call.path.startsWith("/me/player/pause"))?.path,
    ).toBe("/me/player/pause?device_id=phone-api-id");
    expect(await built.engine.getSnapshot()).toMatchObject({
      activeDevice: { name: "Phone", isLocal: false },
    });
  });

  it("does not fall back to the SDK ID when Spotify reports a device without an ID", async () => {
    const { built, calls, plan } = await ready();
    plan("GET /me/player", { value: { device: { id: null, name: "Phone" } } });

    await expect(built.engine.pause()).rejects.toThrow(/did not provide its device ID/);
    expect(calls.some((call) => call.path.startsWith("/me/player/pause"))).toBe(false);
  });

  it("reuses Spotify's resolved command device for consecutive commands", async () => {
    const { built, calls, plan } = await ready();
    calls.length = 0;
    plan("GET /me/player", {
      value: { device: { id: "api-cassette-id", name: "Cassette" }, is_playing: true },
    });

    await built.engine.pause();
    await built.engine.next();

    expect(calls.filter((call) => call.method === "GET" && call.path === "/me/player")).toHaveLength(1);
    expect(calls.filter((call) => call.method !== "GET").map((call) => call.path)).toEqual([
      "/me/player/pause?device_id=api-cassette-id",
      "/me/player/next?device_id=api-cassette-id",
    ]);
  });

  it("re-resolves and retries on the new device after a device error", async () => {
    const { built, calls, plan } = await ready();
    calls.length = 0;
    plan(
      "GET /me/player",
      { value: { device: { id: "old-api-id", name: "Cassette" }, is_playing: true } },
      { value: { device: { id: "new-api-id", name: "Cassette" }, is_playing: true } },
    );
    plan("PUT /me/player/pause", { error: deviceError() }, { value: undefined });

    await built.engine.pause();

    expect(calls.filter((call) => call.method === "GET" && call.path === "/me/player")).toHaveLength(2);
    expect(calls.filter((call) => call.method === "PUT").map((call) => call.path)).toEqual([
      "/me/player/pause?device_id=old-api-id",
      "/me/player/pause?device_id=new-api-id",
    ]);
  });

  it("invalidates the cached command device when refresh sees a different active ID", async () => {
    const { built, calls, plan } = await ready();
    calls.length = 0;
    plan(
      "GET /me/player",
      { value: { device: { id: "old-api-id", name: "Cassette" }, is_playing: true } },
      { value: { device: { id: "new-api-id", name: "Phone" }, is_playing: true } },
      { value: { device: { id: "new-api-id", name: "Phone" }, is_playing: true } },
    );

    await built.engine.pause();
    await built.refreshNow();
    await built.engine.next();

    expect(calls.filter((call) => call.method === "GET" && call.path === "/me/player")).toHaveLength(3);
    expect(calls.filter((call) => call.method === "PUT").map((call) => call.path)).toEqual([
      "/me/player/pause?device_id=old-api-id",
    ]);
    expect(calls.filter((call) => call.method === "POST").map((call) => call.path)).toEqual([
      "/me/player/next?device_id=new-api-id",
    ]);
  });

  it("runs overlapping commands in FIFO order and keeps pending true while queued", async () => {
    const { built, calls, plan } = await ready();
    let release: (() => void) | undefined;
    // Cassette is already the active device, which is the state this test is about: what
    // the line does. Claiming a device it does not hold is a separate step with its own
    // tests, and it would put a transfer in front of the first command here.
    plan("GET /me/player", {
      value: { device: { id: "dev-1", name: "Cassette" }, is_playing: true },
    });
    plan("PUT /me/player/play", {
      run: () =>
        new Promise((resolve) => {
          release = () => resolve(null);
        }),
    });

    const first = built.engine.play();
    const second = built.engine.pause();
    await new Promise((resolve) => realSetTimeout(resolve, 0));

    expect(calls.filter((call) => call.method === "PUT").map((call) => call.path)).toEqual([
      "/me/player/play?device_id=dev-1",
    ]);
    expect((await built.engine.getSnapshot()).pending).toBe(true);

    release?.();
    await Promise.all([first, second]);

    expect(calls.filter((call) => call.method === "PUT").map((call) => call.path)).toEqual([
      "/me/player/play?device_id=dev-1",
      "/me/player/pause?device_id=dev-1",
    ]);
    expect((await built.engine.getSnapshot()).pending).toBe(false);
  });

  it("aborts an active transport request when the session disconnects", async () => {
    const { built, plan } = await ready();
    plan("PUT /me/player/play", {
      run: (signal) =>
        new Promise<unknown>((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new Error("aborted")),
            { once: true },
          );
        }),
    });

    const command = built.engine.play();
    await new Promise((resolve) => realSetTimeout(resolve, 0));
    await built.engine.stop();

    await expect(command).rejects.toThrow(/disconnected/);
    expect((await built.engine.getSnapshot()).connection).toBe("signed-out");
    expect((await built.engine.getSnapshot()).pending).toBe(false);
  });

  it("aborts a command at its deadline and allows the next command to run", async () => {
    const { built, plan } = await ready(5);
    plan("PUT /me/player/play", {
      run: (signal) =>
        new Promise<unknown>((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => {
              const error = new Error("aborted");
              error.name = "AbortError";
              reject(error);
            },
            { once: true },
          );
        }),
    });

    await expect(built.engine.play()).rejects.toThrow(/timed out/);
    expect((await built.engine.getSnapshot()).pending).toBe(false);
    await expect(built.engine.pause()).resolves.toBeUndefined();
  });
});

describe("a command pressed before the device exists", () => {
  it("waits for the device instead of reporting that the player is still starting", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    const built = createSpotifyEngine({ tokens, api: fake.api, timings: { readyTimeoutMs: 500 } });
    await built.engine.start();

    const pressed = built.engine.play();
    fireReady();
    await expect(pressed).resolves.toBeUndefined();
    expect(fake.calls.map((call) => `${call.method} ${call.path}`)).toContain(
      "PUT /me/player/play?device_id=dev-1",
    );
  });

  it("says what to check when no device ever arrives", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    const built = createSpotifyEngine({ tokens, api: fake.api, timings: { readyTimeoutMs: 5 } });
    await built.engine.start();
    await expect(built.engine.play()).rejects.toThrow(/has not registered with Spotify/);
  });
});

describe("a player Spotify names no active device for", () => {
  // The state a reconnect leaves: the SDK is ready and hands back a device id, and
  // Spotify's own read of the player names nothing. The play used to go out anyway,
  // take a 404 "no active device", and show the notice that tells the listener to
  // press Play again - which is the press that had just failed.
  it("claims the device before a pull reaches the player", async () => {
    const { built, calls, plan } = await ready();
    calls.length = 0;
    plan("GET /me/player", { value: null });

    await built.engine.playTracks(["spotify:track:1", "spotify:track:2"]);

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /me/player",
      "PUT /me/player",
      "PUT /me/player/play?device_id=dev-1",
    ]);
    expect(calls[1].body).toEqual({ device_ids: ["dev-1"], play: true });
    expect(calls[2].body).toEqual({ uris: ["spotify:track:1", "spotify:track:2"] });
  });

  it("retries a context that comes back with no active device, and plays", async () => {
    const { built, calls, plan } = await ready();
    calls.length = 0;
    plan(
      "GET /me/player",
      { value: null },
      { value: { device: { id: "dev-1", name: "Cassette" }, is_playing: true } },
    );
    plan("PUT /me/player/play", { error: deviceError() }, { value: null });

    await built.engine.playContext("spotify:album:2");

    expect(calls.filter((call) => call.path.startsWith("/me/player/play")).map((call) => call.path)).toEqual([
      "/me/player/play?device_id=dev-1",
      "/me/player/play?device_id=dev-1",
    ]);
    expect(calls.filter((call) => call.method === "PUT" && call.path === "/me/player")).toHaveLength(2);
    expect(calls.filter((call) => call.path.startsWith("/me/player/play"))[1].body).toEqual({
      context_uri: "spotify:album:2",
    });
  });
});

describe("a skip while something is playing", () => {
  it("transfers with the playing intent instead of landing the device paused", async () => {
    const { built, calls, plan } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "One"));

    plan("POST /me/player/next", { error: deviceError() }, { value: null });
    await built.engine.next();

    const transfer = calls.find((call) => call.method === "PUT" && call.path === "/me/player");
    expect(transfer?.body).toEqual({ device_ids: ["dev-1"], play: true });
    expect(calls.filter((call) => call.path.startsWith("/me/player/next"))).toHaveLength(2);
  });

  it("resumes once when the skip is reported back paused on the new track", async () => {
    const { built, calls, plan } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "One"));
    plan("POST /me/player/next", { value: null });
    await built.engine.next();

    player.handlers?.onState(pausedOn("spotify:track:2", "Two"));
    for (let i = 0; i < 10; i += 1) await Promise.resolve();

    const resumes = calls.filter(
      (call) => call.method === "PUT" && call.path.startsWith("/me/player/play"),
    );
    expect(resumes).toHaveLength(1);
    expect(resumes[0].path).toBe("/me/player/play?device_id=dev-1");
  });

  it("does not resume when a skip leaves the same track paused", async () => {
    const { built, calls, plan } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "One"));
    plan("POST /me/player/next", { value: null });
    await built.engine.next();

    player.handlers?.onState(pausedOn("spotify:track:1", "One"));
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(calls.filter((call) => call.path.startsWith("/me/player/play"))).toHaveLength(0);
  });

  it("does not resume when nothing was playing", async () => {
    const { built, calls, plan } = await ready();
    player.handlers?.onState({ ...playing("spotify:track:1", "One"), paused: true });
    plan("POST /me/player/next", { value: null });
    await built.engine.next();
    player.handlers?.onState(pausedOn("spotify:track:2", "Two"));
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(calls.filter((call) => call.path.startsWith("/me/player/play"))).toHaveLength(0);
  });
});

describe("a transfer that never lands", () => {
  it("transfers a bounded number of times, then says what to check", async () => {
    const { built, calls, plan } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "One"));
    plan("POST /me/player/next", { error: deviceError() }, { error: deviceError() }, { error: deviceError() });

    await expect(built.engine.next()).rejects.toThrow(/Premium/);
    expect(calls.filter((call) => call.method === "PUT" && call.path === "/me/player")).toHaveLength(2);
    expect(calls.filter((call) => call.path.startsWith("/me/player/next"))).toHaveLength(3);
    expect((await built.engine.getSnapshot()).pending).toBe(false);
  });

  it("never shows the old give-it-a-moment wording", async () => {
    const { built, plan } = await ready();
    plan("POST /me/player/next", { error: deviceError() }, { error: deviceError() }, { error: deviceError() });
    const error = await built.engine.next().catch((cause: Error) => cause);
    expect(String(error)).not.toMatch(/Give it a moment/);
  });
});

describe("the engine snapshot", () => {
  it("reports SDK playback state without inventing an active Spotify device ID", async () => {
    const { built } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "One"));

    expect(await built.engine.getSnapshot()).toMatchObject({
      activeDevice: null,
      positionMs: 1000,
    });
  });

  it("reports an external active device and its position", async () => {
    const { built, plan } = await ready();
    plan("GET /me/player", {
      value: {
        device: { id: "phone-1", name: "Phone" },
        is_playing: true,
        progress_ms: 4200,
      },
    });
    await built.refreshNow();

    expect(await built.engine.getSnapshot()).toMatchObject({
      activeDevice: { name: "Phone", isLocal: false },
      positionMs: 4200,
    });
  });
});

describe("active-device controls", () => {
  it("offers Play here only for a known non-Cassette active device", () => {
    expect(shouldOfferPlayHere({ name: "Cassette", isLocal: true })).toBe(false);
    expect(shouldOfferPlayHere({ name: "Phone", isLocal: false })).toBe(true);
    expect(shouldOfferPlayHere(null)).toBe(false);
  });

  it("takes the device when play is pressed while another device is active", async () => {
    const { built, calls, plan } = await ready();
    // The phone is playing. Pressing play in Cassette has to move playback to
    // Cassette, not send a command that Spotify applies on the phone.
    plan(
      "GET /me/player",
      { value: { device: { id: "phone-1", name: "Phone" }, is_playing: true } },
      { value: { device: { id: "api-cassette-id", name: "Cassette" }, is_playing: true } },
    );

    await built.engine.play();

    const transfer = calls.find((call) => call.method === "PUT" && call.path === "/me/player");
    expect(transfer?.body).toEqual({ device_ids: ["dev-1"], play: true });
    const played = calls.filter((call) => call.path.startsWith("/me/player/play"));
    expect(played).toHaveLength(1);
    expect(played[0]?.path).toContain("device_id=dev-1");
  });

  it("transfers Play here to the SDK device and waits for Spotify's reported Cassette ID", async () => {
    const { built, calls, plan } = await ready();
    plan(
      "GET /me/player",
      { value: { device: { id: "phone-1", name: "Phone" }, is_playing: true } },
      { value: { device: { id: "api-cassette-id", name: "Cassette" }, is_playing: true } },
    );

    await built.engine.playHere();

    expect(calls.find((call) => call.method === "PUT" && call.path === "/me/player")?.body).toEqual({
      device_ids: ["dev-1"],
      play: true,
    });
    expect(await built.engine.getSnapshot()).toMatchObject({
      activeDevice: { name: "Cassette", isLocal: true },
    });
  });
});

describe("the SDK handle", () => {
  it("is started once when two starts overlap", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    const built = createSpotifyEngine({ tokens, api: fake.api });
    player.gate = new Promise<void>((resolve) => globalThis.setTimeout(resolve, 5));
    const first = built.engine.start();
    const second = built.engine.start();
    await Promise.all([first, second]);
    expect(player.startCalls).toBe(1);
  });

  it("is disconnected when it arrives after a teardown", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    const built = createSpotifyEngine({ tokens, api: fake.api });
    let release = () => {};
    player.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = built.engine.start();
    built.dispose();
    release();
    await started;
    expect(player.handles).toHaveLength(1);
    expect(player.handles[0].disconnect).toHaveBeenCalledTimes(1);
  });
});

describe("the clock the sung line reads", () => {
  it("publishes an anchor that advances between reports", async () => {
    const { built } = await ready();
    const seen: PlaybackSnapshot[] = [];
    built.engine.subscribe((snapshot) => seen.push(snapshot));

    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    const latest = seen.at(-1)!;
    const anchor = latest.positionAnchor;

    expect(anchor).toMatchObject({ positionMs: 1_000, speed: 1 });
    // Two seconds later, with no new report, the panel is where the song actually is.
    expect(positionAt(anchor!, anchor!.atMs + 2_000, latest.durationMs)).toBe(3_000);
  });

  it("stops the clock when playback stops", async () => {
    const { built } = await ready();
    const seen: PlaybackSnapshot[] = [];
    built.engine.subscribe((snapshot) => seen.push(snapshot));

    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    player.handlers?.onState({ ...playing("spotify:track:1", "Window Seat"), paused: true, position: 42_000 });
    const latest = seen.at(-1)!;
    const anchor = latest.positionAnchor;

    expect(anchor).toMatchObject({ positionMs: 42_000, speed: 0 });
    expect(positionAt(anchor!, anchor!.atMs + 5_000, latest.durationMs)).toBe(42_000);
  });
});

describe("the volume on the first snapshot", () => {
  it("is born at the volume the player is created with, not at 100%", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    const built = createSpotifyEngine({ tokens, api: fake.api });
    expect((await built.engine.getSnapshot()).volume).toBe(INITIAL_VOLUME);
    expect(INITIAL_VOLUME).toBeLessThan(1);
  });

  it("stays at the born volume when the player will not report its own", async () => {
    player.volumeFails = true;
    const { built } = await ready();
    expect((await built.engine.getSnapshot()).volume).toBe(INITIAL_VOLUME);
  });

  it("lands the ready-time read even when ready beats the handle", async () => {
    const { createSpotifyEngine } = await import("./provider");
    const fake = createFakeApi();
    player.sdkVolume = 0.42;
    let release = () => {};
    player.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const built = createSpotifyEngine({ tokens, api: fake.api });
    const started = built.engine.start();
    await vi.waitFor(() => expect(player.handlers).not.toBeNull());
    fireReady();
    release();
    await started;
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect((await built.engine.getSnapshot()).volume).toBeCloseTo(0.42);
  });

  it("reads the player's own volume as soon as it starts", async () => {
    // The SDK state has no volume, so the snapshot starts at 100% unless the player is asked.
    player.sdkVolume = 0.42;
    const { built } = await ready();
    expect((await built.engine.getSnapshot()).volume).toBeCloseTo(0.42);
  });

  it("lets Spotify's own reading of the device volume win on the next poll", async () => {
    player.sdkVolume = 0.42;
    const { built, plan } = await ready();
    plan("GET /me/player", {
      value: {
        device: { id: "dev-1", name: "Cassette", volume_percent: 30 },
        is_playing: false,
        progress_ms: 0,
        item: null,
      },
    });
    await built.refreshNow();
    expect((await built.engine.getSnapshot()).volume).toBeCloseTo(0.3);
  });
});

describe("completing a track the player cannot describe", () => {
  const described = {
    device: { id: "dev-1", name: "Cassette", volume_percent: 42 },
    is_playing: true,
    progress_ms: 1000,
    item: {
      uri: "spotify:track:1",
      name: "Window Seat",
      duration_ms: 200_000,
      disc_number: 2,
      popularity: 55,
      external_ids: { isrc: "GBAYE0000001" },
      external_urls: { spotify: "https://open.spotify.com/track/1" },
      artists: [{ name: "The Paper Lanterns" }],
      album: { name: "Night Buses", uri: "spotify:album:1", images: [] },
    },
  };

  it("completes a track the player already reported", async () => {
    const { built, plan } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    expect((await built.engine.getSnapshot()).track?.isrc).toBeUndefined();

    plan("GET /me/player", { value: described });
    await built.refreshNow();

    expect((await built.engine.getSnapshot()).track).toMatchObject({
      id: "spotify:track:1",
      title: "Window Seat",
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/1",
    });
  });

  it("keeps the API's description when the player reports the same track again", async () => {
    const { built, plan } = await ready();
    plan("GET /me/player", { value: described });
    await built.refreshNow();
    expect((await built.engine.getSnapshot()).track).toBeNull();

    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    const track = (await built.engine.getSnapshot()).track;
    expect(track?.title).toBe("Window Seat");
    expect(track?.isrc).toBe("GBAYE0000001");
    expect(track?.discNumber).toBe(2);
  });

  it("takes the fields from the player's own report when it carries them", async () => {
    const { built } = await ready();
    player.handlers?.onState({
      paused: false,
      position: 1000,
      duration: 200_000,
      track_window: {
        current_track: {
          uri: "spotify:track:1",
          name: "Window Seat",
          duration_ms: 200_000,
          disc_number: 2,
          popularity: 55,
          external_ids: { isrc: "GBAYE0000001" },
          external_urls: { spotify: "https://open.spotify.com/track/1" },
        },
      },
    });
    expect((await built.engine.getSnapshot()).track).toMatchObject({
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/1",
    });
  });

  it("keeps the isrc when a later poll describes the track more thinly", async () => {
    const { built, plan } = await ready();
    plan("GET /me/player", { value: described });
    await built.refreshNow();
    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    expect((await built.engine.getSnapshot()).track?.isrc).toBe("GBAYE0000001");

    // The next poll's item has no external ids at all. It replaces the cached
    // API description, so only the snapshot still holds the isrc; the player
    // reporting the same thin track again must not strip it.
    plan("GET /me/player", {
      value: {
        ...described,
        item: {
          uri: "spotify:track:1",
          name: "Window Seat",
          duration_ms: 200_000,
          artists: [{ name: "The Paper Lanterns" }],
          album: { name: "Night Buses", uri: "spotify:album:1", images: [] },
        },
      },
    });
    await built.refreshNow();
    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    expect((await built.engine.getSnapshot()).track).toMatchObject({
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/1",
    });
  });

  it("keeps it through the reconcile that follows a command", async () => {
    const { built, plan } = await ready();
    plan("GET /me/player", { value: described });
    await built.refreshNow();
    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    expect((await built.engine.getSnapshot()).track?.isrc).toBe("GBAYE0000001");

    // A pause reconciles against the SDK's own state, which describes no isrc.
    player.currentState = playing("spotify:track:1", "Window Seat");
    await built.engine.pause();
    // The reconcile runs after the coordinator's settle window, not when the command returns.
    await new Promise((resolve) => realSetTimeout(resolve, 700));
    expect((await built.engine.getSnapshot()).track?.isrc).toBe("GBAYE0000001");
  });
});

describe("the clock while the window is hidden", () => {
  it("stops while the window is hidden and moves again when it is back", async () => {
    const { built } = await ready();
    player.handlers?.onState(playing("spotify:track:1", "Window Seat"));
    // The engine's first interval is the one second ticker; the poller is the second.
    const tick = player.intervals[0];
    expect(typeof tick).toBe("function");
    const before = (await built.engine.getSnapshot()).positionMs;

    // Long enough that a tick which ignored visibility would move the clock.
    await new Promise((resolve) => realSetTimeout(resolve, 20));

    vi.stubGlobal("document", { hidden: true });
    tick();
    expect((await built.engine.getSnapshot()).positionMs).toBe(before);

    vi.stubGlobal("document", { hidden: false });
    tick();
    expect((await built.engine.getSnapshot()).positionMs).toBeGreaterThan(before);
  });
});
