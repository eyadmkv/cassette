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
  },
  listeners: [] as ((state: unknown) => void)[],
  commands: [] as Record<string, unknown>[],
  failStart: false,
}));

vi.mock("../native", () => ({
  onSoloistState: async (handler: (state: unknown) => void) => {
    native.listeners.push(handler);
    return () => {
      native.listeners = native.listeners.filter((listener) => listener !== handler);
    };
  },
  soloistGetState: async () => native.state,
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
      track: { ...baseState().track, title: "Second track" },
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
