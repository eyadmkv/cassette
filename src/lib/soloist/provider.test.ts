/**
 * The retired Soloist engine, exercised on its own.
 *
 * Nothing in the app constructs this module any more: the session starts Spotify's SDK player
 * and there is no way to ask for Soloist. These tests are the only place the code runs, which is
 * the point of keeping them: the work is proven and the decision may be revisited. If Soloist is
 * ever removed from the tree, this file goes with it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  state: {
    endpointValidated: true,
    connection: "ready",
    activeDevice: { name: "Cassette", isLocal: true },
    pending: false,
    playing: true,
    track: {
      id: "spotify:track:1",
      title: "Window Seat",
      artist: "The Paper Lanterns",
      album: "Night Buses",
      albumId: "spotify:album:1",
      artworkUrl: "https://example.com/cover.jpg",
      durationMs: 180_000,
    },
    positionMs: 42_000,
    durationMs: 180_000,
    volume: 0.42,
    shuffle: true,
    repeat: "all",
    message: undefined as string | undefined,
  } as Record<string, unknown>,
  listeners: [] as ((state: unknown) => void)[],
  commands: [] as Record<string, unknown>[],
  failStart: false,
  getStateDeferred: null as Promise<unknown> | null,
}));

vi.mock("../native", () => ({
  onSoloistState: async (handler: (state: unknown) => void) => {
    native.listeners.push(handler);
    return () => {
      native.listeners = native.listeners.filter((listener) => listener !== handler);
    };
  },
  soloistGetState: async () => native.getStateDeferred ?? native.state,
  soloistSend: async (operation: Record<string, unknown>) => {
    native.commands.push(operation);
  },
  soloistStart: async () => {
    if (native.failStart) throw new Error("Soloist process failed to start.");
  },
  soloistStop: async () => undefined,
}));

import { createSoloistEngine, mapSoloistSnapshot } from "./provider";

const baseState = () => ({
  endpointValidated: true,
  connection: "ready",
  activeDevice: { name: "Cassette", isLocal: true },
  pending: false,
  playing: true,
  track: {
    id: "spotify:track:1",
    title: "Window Seat",
    artist: "The Paper Lanterns",
    album: "Night Buses",
    albumId: "spotify:album:1",
    artworkUrl: "https://example.com/cover.jpg",
    durationMs: 180_000,
  },
  positionMs: 42_000,
  durationMs: 180_000,
  volume: 0.42,
  shuffle: true,
  repeat: "all",
  message: undefined,
});

beforeEach(() => {
  native.state = baseState();
  native.listeners = [];
  native.commands = [];
  native.failStart = false;
  native.getStateDeferred = null;
});

describe("Soloist snapshot mapping", () => {
  it("maps track, transport, timeline, volume, options and Cassette device state", () => {
    const mapped = mapSoloistSnapshot(baseState());

    expect(mapped.endpointValidated).toBe(true);
    expect(mapped.snapshot).toMatchObject({
      connection: "ready",
      activeDevice: { name: "Cassette", isLocal: true },
      playing: true,
      track: {
        id: "spotify:track:1",
        title: "Window Seat",
        artist: "The Paper Lanterns",
        album: "Night Buses",
        albumId: "spotify:album:1",
        artworkUrl: "https://example.com/cover.jpg",
        durationMs: 180_000,
      },
      positionMs: 42_000,
      durationMs: 180_000,
      volume: 0.42,
      shuffle: true,
      repeat: "all",
      pending: false,
    });
  });

  it("passes the track's isrc, disc number, popularity and web URL through", () => {
    const mapped = mapSoloistSnapshot({
      ...baseState(),
      track: {
        ...baseState().track,
        primaryArtist: "The Paper Lanterns",
        discNumber: 2,
        spotifyUrl: "https://open.spotify.com/track/1",
        isrc: "GBAYE0000001",
        popularity: 55,
      },
    });
    expect(mapped.snapshot.track).toMatchObject({
      primaryArtist: "The Paper Lanterns",
      discNumber: 2,
      spotifyUrl: "https://open.spotify.com/track/1",
      isrc: "GBAYE0000001",
      popularity: 55,
    });
  });

  it("preserves timestamp and playback speed from native position samples", () => {
    const mapped = mapSoloistSnapshot({
      ...baseState(),
      positionTimestampMs: 123_456,
      positionSpeed: 1.25,
    });
    expect(mapped.positionSample).toEqual({
      positionMs: 42_000,
      timestampMs: 123_456,
      speed: 1.25,
    });
  });

  it("keeps a known isrc when a later payload describes the same track thinly", async () => {
    const { engine } = createSoloistEngine();
    await engine.start();
    native.listeners[0]({
      ...baseState(),
      track: { ...baseState().track, isrc: "GBAYE0000001", discNumber: 2 },
    });
    native.listeners[0](baseState());
    expect((await engine.getSnapshot()).track).toMatchObject({
      isrc: "GBAYE0000001",
      discNumber: 2,
    });
    await engine.stop();
  });

  it("marks another active device as external even if the native payload says local", () => {
    const mapped = mapSoloistSnapshot({
      ...baseState(),
      activeDevice: { name: "Phone", isLocal: true },
    });
    expect(mapped.snapshot.activeDevice).toEqual({ name: "Phone", isLocal: false });
  });

  it("normalizes malformed optional fields without inventing a track", () => {
    const mapped = mapSoloistSnapshot({
      endpointValidated: false,
      connection: "error",
      activeDevice: null,
      track: null,
      positionMs: -4,
      durationMs: Number.NaN,
      volume: 4,
      shuffle: false,
      repeat: "invalid",
    });
    expect(mapped.snapshot).toMatchObject({
      connection: "error",
      activeDevice: null,
      track: null,
      positionMs: 0,
      durationMs: 0,
      volume: 1,
      repeat: "off",
    });
  });
});

describe("Soloist PlaybackEngine", () => {
  it("subscribes to native state changes and refreshes the app snapshot", async () => {
    const { engine } = createSoloistEngine();
    await engine.start();
    native.listeners[0]({
      ...baseState(),
      playing: false,
      track: { ...baseState().track, id: "spotify:track:2", title: "Second track" },
      positionMs: 8_000,
      volume: 0.7,
      repeat: "one",
    });

    expect(await engine.getSnapshot()).toMatchObject({
      playing: false,
      track: { title: "Second track" },
      positionMs: 8_000,
      volume: 0.7,
      repeat: "one",
    });
    await engine.stop();
  });

  it("maps repeat, seek, volume, queue and playback operations to Soloist commands", async () => {
    const { engine } = createSoloistEngine();
    await engine.start();

    await engine.play();
    await engine.playHere();
    await engine.pause();
    await engine.next();
    await engine.previous();
    await engine.seek(12_345.6);
    await engine.setVolume(0.63);
    await engine.playTracks(["spotify:track:1", "spotify:track:2", "spotify:track:3"], "spotify:track:2");
    await engine.playContext("spotify:album:1");
    await engine.enqueue("spotify:track:4");
    await engine.setShuffle(true);
    await engine.setRepeat("one");
    await engine.setRepeat("all");
    await engine.setRepeat("off");

    const commands = native.commands.map((entry) => ({
      command: entry.command,
      ...entry,
    }));
    expect(commands).toEqual(expect.arrayContaining([
      expect.objectContaining({ command: "play" }),
      expect.objectContaining({ command: "activate" }),
      expect.objectContaining({ command: "pause" }),
      expect.objectContaining({ command: "skip_next" }),
      expect.objectContaining({ command: "skip_prev" }),
      expect.objectContaining({ command: "seek", position_ms: 12_346 }),
      expect.objectContaining({ command: "set_volume", volume: 63 }),
      expect.objectContaining({ command: "add_to_queue", uri: "spotify:track:3" }),
      expect.objectContaining({ command: "set_shuffle", enabled: true }),
      expect.objectContaining({ command: "set_repeat_context", enabled: false }),
      expect.objectContaining({ command: "set_repeat_track", enabled: true }),
    ]));
    const playWithTrack = native.commands.find(
      (entry) => entry.command === "play" && entry.uri === "spotify:track:2",
    );
    expect(playWithTrack).toBeDefined();

    expect(
      native.commands
        .filter((entry) => String(entry.command).startsWith("set_repeat"))
        .map(({ command, enabled }) => [command, enabled]),
    ).toEqual([
      ["set_repeat_context", false],
      ["set_repeat_track", true],
      ["set_repeat_track", false],
      ["set_repeat_context", true],
      ["set_repeat_track", false],
      ["set_repeat_context", false],
    ]);
    await engine.stop();
  });

  it("does not let an older backward position sample regress playback", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    native.state = { ...baseState(), positionMs: 10_000, positionTimestampMs: 100_000, positionSpeed: 1 };
    const { engine } = createSoloistEngine();
    await engine.start();
    await vi.advanceTimersByTimeAsync(2_000);

    native.listeners[0]({
      ...baseState(),
      positionMs: 10_500,
      positionTimestampMs: 101_000,
      positionSpeed: 1,
    });

    expect((await engine.getSnapshot()).positionMs).toBeGreaterThanOrEqual(12_000);
    await engine.stop();
    vi.useRealTimers();
  });

  it("allows a deliberate backward seek despite older playback samples", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    native.state = { ...baseState(), positionMs: 30_000, positionTimestampMs: 100_000, positionSpeed: 1 };
    const { engine } = createSoloistEngine();
    await engine.start();
    await engine.seek(5_000);
    expect((await engine.getSnapshot()).positionMs).toBe(5_000);

    native.listeners[0]({
      ...baseState(),
      positionMs: 29_000,
      positionTimestampMs: 99_000,
      positionSpeed: 1,
    });
    expect((await engine.getSnapshot()).positionMs).toBe(5_000);

    native.listeners[0]({
      ...baseState(),
      positionMs: 5_200,
      positionTimestampMs: 100_100,
      positionSpeed: 1,
    });
    expect((await engine.getSnapshot()).positionMs).toBe(5_200);
    await engine.stop();
    vi.useRealTimers();
  });

  it("accepts a lower position when the track changes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    native.state = { ...baseState(), positionMs: 30_000, positionTimestampMs: 100_000, positionSpeed: 1 };
    const { engine } = createSoloistEngine();
    await engine.start();

    native.listeners[0]({
      ...baseState(),
      track: { ...baseState().track, id: "spotify:track:2", title: "Second track" },
      positionMs: 1_000,
      positionTimestampMs: 100_000,
      positionSpeed: 1,
    });

    expect(await engine.getSnapshot()).toMatchObject({
      track: { id: "spotify:track:2", title: "Second track" },
      positionMs: 1_000,
    });
    await engine.stop();
    vi.useRealTimers();
  });

  it("ignores the initial state read when a newer event arrives first", async () => {
    let resolveInitialState!: (value: unknown) => void;
    native.getStateDeferred = new Promise((resolve) => {
      resolveInitialState = resolve;
    });
    const { engine } = createSoloistEngine();
    const starting = engine.start();
    await vi.waitFor(() => expect(native.listeners).toHaveLength(1));

    native.listeners[0]({
      ...baseState(),
      positionMs: 8_000,
      track: { ...baseState().track, title: "Newer event" },
    });
    resolveInitialState({
      ...baseState(),
      positionMs: 2_000,
      track: { ...baseState().track, title: "Older initial read" },
    });
    await starting;

    expect(await engine.getSnapshot()).toMatchObject({
      positionMs: 8_000,
      track: { title: "Newer event" },
    });
    await engine.stop();
  });

  it("rejects startup when the native service cannot validate its endpoint", async () => {
    native.state = {
      ...baseState(),
      endpointValidated: false,
      connection: "error",
      message: "Soloist executable was not found.",
    };
    const { engine } = createSoloistEngine();
    await expect(engine.start()).rejects.toThrow("Soloist executable was not found.");
    await engine.stop();
  });
});
