import { describe, expect, it } from "vitest";
import { positionAt } from "../lyrics/clock";
import {
  createLocalEngine,
  isLocalId,
  pathOf,
  toLocalId,
  type LocalAudio,
} from "./engine";
import type { LocalTrack } from "./types";

/** An audio element that holds a position and reports what happened to it. */
class FakeAudio implements LocalAudio {
  src = "";
  currentTime = 0;
  duration = 240;
  paused = true;
  volume = 1;
  played = 0;
  private handlers = new Map<string, Set<() => void>>();

  play(): Promise<void> {
    this.played += 1;
    this.paused = false;
    this.fire("play");
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
    this.fire("pause");
  }

  addEventListener(type: string, handler: () => void): void {
    const set = this.handlers.get(type) ?? new Set();
    set.add(handler);
    this.handlers.set(type, set);
  }

  removeEventListener(type: string, handler: () => void): void {
    this.handlers.get(type)?.delete(handler);
  }

  fire(type: string): void {
    for (const handler of this.handlers.get(type) ?? []) handler();
  }
}

function track(path: string, extra: Partial<LocalTrack> = {}): LocalTrack {
  return {
    id: path,
    path,
    title: "Everything In Its Right Place",
    artist: "Radiohead",
    albumArtist: "Radiohead",
    album: "Kid A",
    albumKey: "radiohead\u001fkid a",
    durationMs: 240_000,
    guessed: [],
    ...extra,
  };
}

function storage(): Storage {
  const held = new Map<string, string>();
  return {
    get length() {
      return held.size;
    },
    clear: () => held.clear(),
    getItem: (key: string) => held.get(key) ?? null,
    key: (index: number) => [...held.keys()][index] ?? null,
    removeItem: (key: string) => void held.delete(key),
    setItem: (key: string, value: string) => void held.set(key, value),
  };
}

function build(held?: Storage, at = 1_000_000) {
  const audio = new FakeAudio();
  const store = held ?? storage();
  const engine = createLocalEngine({
    url: (path) => `asset://${path}`,
    storage: store,
    createAudio: () => audio,
    now: () => at,
  });
  return { engine, audio, store };
}

describe("a local track's id", () => {
  it("is its path behind a prefix, and comes back out again", () => {
    const path = "/music/Radiohead/Kid A/01 Everything.flac";
    expect(toLocalId(path)).toBe(`local:${path}`);
    expect(isLocalId(toLocalId(path))).toBe(true);
    expect(isLocalId("spotify:track:abc")).toBe(false);
    expect(pathOf(toLocalId(path))).toBe(path);
  });
});

describe("createLocalEngine", () => {
  it("plays a path through the element and puts the track on the deck", async () => {
    const { engine, audio } = build();
    engine.remember([track("/m/a.flac")]);

    await engine.playTracks([toLocalId("/m/a.flac")]);

    expect(audio.src).toBe("asset:///m/a.flac");
    expect(audio.played).toBe(1);
    const snapshot = await engine.getSnapshot();
    expect(snapshot.track?.title).toBe("Everything In Its Right Place");
    expect(snapshot.track?.id).toBe(toLocalId("/m/a.flac"));
    expect(snapshot.playing).toBe(true);
    expect(snapshot.durationMs).toBe(240_000);
  });

  it("publishes the anchor the rest of the app reads, moving at the element's speed", async () => {
    const { engine, audio } = build();
    engine.remember([track("/m/a.flac")]);
    await engine.playTracks([toLocalId("/m/a.flac")]);

    audio.currentTime = 30;
    const snapshot = await engine.getSnapshot();
    expect(snapshot.positionMs).toBe(30_000);
    expect(snapshot.positionAnchor).toEqual({ positionMs: 30_000, atMs: 1_000_000, speed: 1 });
    // The same clock the lyrics panel, the tray and the media session use.
    expect(positionAt(snapshot.positionAnchor!, 1_005_000, snapshot.durationMs)).toBe(35_000);
  });

  it("stops the clock when it is paused, without losing the position", async () => {
    const { engine, audio } = build();
    engine.remember([track("/m/a.flac")]);
    await engine.playTracks([toLocalId("/m/a.flac")]);
    audio.currentTime = 42;

    await engine.pause();

    const snapshot = await engine.getSnapshot();
    expect(snapshot.playing).toBe(false);
    expect(snapshot.positionAnchor?.speed).toBe(0);
    expect(snapshot.positionMs).toBe(42_000);
  });

  it("resumes a saved position, and starts a track that had finished from the top", async () => {
    const store = storage();
    store.setItem(
      "cassette.local.positions",
      JSON.stringify({ "/m/a.flac": 61_000, "/m/b.flac": 239_000 }),
    );
    const { engine, audio } = build(store);
    engine.remember([track("/m/a.flac"), track("/m/b.flac", { path: "/m/b.flac", id: "/m/b.flac" })]);

    await engine.playTracks([toLocalId("/m/a.flac")]);
    expect(audio.currentTime).toBe(61);

    await engine.playTracks([toLocalId("/m/b.flac")]);
    // 239 of 240 seconds is the track finishing, not somewhere to pick up.
    expect(audio.currentTime).toBe(0);
  });

  it("writes the position down when it pauses, and reads it back next time", async () => {
    const store = storage();
    const first = build(store);
    first.engine.remember([track("/m/a.flac")]);
    await first.engine.playTracks([toLocalId("/m/a.flac")]);
    first.audio.currentTime = 75;
    await first.engine.pause();

    const second = build(store);
    second.engine.remember([track("/m/a.flac")]);
    await second.engine.playTracks([toLocalId("/m/a.flac")]);
    expect(second.audio.currentTime).toBe(75);
  });

  it("seeks to a clamped position and publishes it", async () => {
    const { engine, audio } = build();
    engine.remember([track("/m/a.flac")]);
    await engine.playTracks([toLocalId("/m/a.flac")]);

    await engine.seek(1_000_000);

    expect(audio.currentTime).toBe(240);
    expect((await engine.getSnapshot()).positionMs).toBe(240_000);
  });

  it("moves to the next file in the queue when one ends", async () => {
    const { engine, audio } = build();
    engine.remember([
      track("/m/a.flac"),
      track("/m/b.flac", { path: "/m/b.flac", id: "/m/b.flac", title: "Kid A" }),
    ]);
    await engine.playTracks([toLocalId("/m/a.flac"), toLocalId("/m/b.flac")]);

    audio.fire("ended");

    await Promise.resolve();
    await Promise.resolve();
    expect(audio.src).toBe("asset:///m/b.flac");
  });

  it("needs no account: it is ready with nothing connected", async () => {
    const { engine } = build();
    const snapshot = await engine.getSnapshot();
    expect(snapshot.connection).toBe("ready");
    expect(snapshot.activeDevice).toEqual({ name: "This computer", isLocal: true });
    expect(snapshot.track).toBeNull();
    expect(engine.isActive()).toBe(false);
  });
});
