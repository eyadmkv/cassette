import { describe, expect, it } from "vitest";
import { emptySnapshot, type PlaybackEngine, type PlaybackSnapshot } from "../playback";
import { toLocalId, type LocalEngine } from "./engine";
import { createRoutedEngine } from "./routed";

function fakeEngine(initial: Partial<PlaybackSnapshot> = {}): PlaybackEngine & {
  snapshot: PlaybackSnapshot;
  calls: string[];
  push(next: Partial<PlaybackSnapshot>): void;
} {
  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  const state: { snapshot: PlaybackSnapshot; calls: string[] } = {
    snapshot: { ...emptySnapshot, ...initial },
    calls: [],
  };
  const engine = {
    snapshot: state.snapshot,
    get calls() {
      return state.calls;
    },
    push(next: Partial<PlaybackSnapshot>) {
      state.snapshot = { ...state.snapshot, ...next };
      engine.snapshot = state.snapshot;
      for (const listener of listeners) listener(state.snapshot);
    },
    start: async () => void state.calls.push("start"),
    stop: async () => void state.calls.push("stop"),
    getSnapshot: async () => state.snapshot,
    subscribe(listener: (snapshot: PlaybackSnapshot) => void) {
      listeners.add(listener);
      listener(state.snapshot);
      return () => listeners.delete(listener);
    },
    play: async () => void state.calls.push("play"),
    playHere: async () => void state.calls.push("playHere"),
    pause: async () => void state.calls.push("pause"),
    next: async () => void state.calls.push("next"),
    previous: async () => void state.calls.push("previous"),
    seek: async (positionMs: number) => void state.calls.push(`seek:${positionMs}`),
    setVolume: async (volume: number) => void state.calls.push(`volume:${volume}`),
    playTracks: async (ids: string[]) => void state.calls.push(`tracks:${ids.join(",")}`),
    playContext: async (uri: string) => void state.calls.push(`context:${uri}`),
    enqueue: async (uri: string) => void state.calls.push(`queue:${uri}`),
    setShuffle: async (on: boolean) => void state.calls.push(`shuffle:${on}`),
    setRepeat: async () => void state.calls.push("repeat"),
  };
  return engine;
}

function fakeLocal(active: boolean): LocalEngine & { calls: string[]; setActive(on: boolean): void } {
  const state = { active, calls: [] as string[] };
  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  const snapshot = (): PlaybackSnapshot => ({
    ...emptySnapshot,
    connection: "ready",
    activeDevice: state.active ? { name: "This computer", isLocal: true } : null,
    track: state.active
      ? { id: toLocalId("/m/a.flac"), title: "A", artist: "", album: "", durationMs: 1000 }
      : null,
  });
  const engine = {
    get calls() {
      return state.calls;
    },
    setActive(on: boolean) {
      state.active = on;
      for (const listener of listeners) listener(snapshot());
    },
    start: async () => void state.calls.push("start"),
    stop: async () => void state.calls.push("stop"),
    getSnapshot: async () => snapshot(),
    subscribe(listener: (next: PlaybackSnapshot) => void) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    play: async () => void state.calls.push("play"),
    playHere: async () => void state.calls.push("playHere"),
    pause: async () => void state.calls.push("pause"),
    next: async () => void state.calls.push("next"),
    previous: async () => void state.calls.push("previous"),
    seek: async () => void state.calls.push("seek"),
    setVolume: async () => void state.calls.push("volume"),
    playTracks: async (ids: string[]) => void state.calls.push(`tracks:${ids.join(",")}`),
    playContext: async () => void state.calls.push("context"),
    enqueue: async () => void state.calls.push("enqueue"),
    setShuffle: async () => void state.calls.push("shuffle"),
    setRepeat: async () => void state.calls.push("repeat"),
    remember: () => undefined,
    isActive: () => state.active,
    rows: () => [],
  };
  return engine;
}

describe("createRoutedEngine", () => {
  it("sends a local id to the local engine and a Spotify URI to the streaming one", async () => {
    const streaming = fakeEngine();
    const local = fakeLocal(false);
    const routed = createRoutedEngine(() => streaming, local);

    await routed.playTracks([toLocalId("/m/a.flac")]);
    await routed.playTracks(["spotify:track:abc"]);

    expect(local.calls).toContain("tracks:local:/m/a.flac");
    expect(streaming.calls).toContain("tracks:spotify:track:abc");
    expect(local.calls.some((call) => call.includes("spotify:"))).toBe(false);
  });

  it("shows the local deck while a local tape is on it, and the streaming one otherwise", async () => {
    const streaming = fakeEngine({ connection: "ready" });
    const local = fakeLocal(false);
    const routed = createRoutedEngine(() => streaming, local);
    const seen: PlaybackSnapshot[] = [];
    routed.subscribe((snapshot) => seen.push(snapshot));

    local.setActive(true);

    expect(seen.at(-1)?.activeDevice?.isLocal).toBe(true);
    expect(routed.localActive()).toBe(true);

    local.setActive(false);
    expect(seen.at(-1)?.activeDevice?.isLocal).not.toBe(true);
  });

  it("plays a local tape with no streaming engine at all", async () => {
    const local = fakeLocal(true);
    const routed = createRoutedEngine(() => null, local);

    await routed.playTracks([toLocalId("/m/a.flac")]);

    expect(local.calls).toContain("tracks:local:/m/a.flac");
    expect((await routed.getSnapshot()).connection).toBe("ready");
  });

  it("pauses both, so a pause can never leave one of them playing", async () => {
    const streaming = fakeEngine();
    const local = fakeLocal(false);
    const routed = createRoutedEngine(() => streaming, local);

    await routed.pause();

    expect(local.calls).toContain("pause");
    expect(streaming.calls).toContain("pause");
  });
});
