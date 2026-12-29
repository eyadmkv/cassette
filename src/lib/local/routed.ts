/**
 * One engine for two sources.
 *
 * The app holds a single playback boundary and asks it to play a list of ids. A local tape's id
 * is `local:` and then a path; everything else is a Spotify URI. That is the whole of the routing
 * rule, and it is here rather than in App so there is one place to read it.
 *
 * Which snapshot the app sees follows the deck: while a local tape is loaded the local engine
 * answers, and when nothing local is on the deck the streaming engine does. A signed-out app has
 * no streaming engine at all, and local playback still works there, which is the case the whole
 * feature exists for.
 */
import type { PlaybackEngine, PlaybackSnapshot, Repeat } from "../playback";
import { emptySnapshot } from "../playback";
import { isLocalId, type LocalEngine } from "./engine";

export type RoutedEngine = PlaybackEngine & {
  /** True while a local tape is what the deck is holding. */
  localActive(): boolean;
};

export function createRoutedEngine(
  streamingEngine: () => PlaybackEngine | null,
  local: LocalEngine,
): RoutedEngine {
  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();

  let localCache: PlaybackSnapshot = emptySnapshot;
  let streamingCache: PlaybackSnapshot = emptySnapshot;
  let subscribed: { engine: PlaybackEngine; stop: () => void } | null = null;

  /**
   * The streaming engine the session is offering right now. It is not fixed at construction: a
   * session that connects later hands over a different one, and the routed engine has to follow
   * it rather than keep listening to the one that was there at startup.
   */
  function streaming(): PlaybackEngine | null {
    const next = streamingEngine();
    if (next === subscribed?.engine) return next;
    subscribed?.stop();
    subscribed = null;
    streamingCache = next ? streamingCache : emptySnapshot;
    if (next) {
      // Claimed before subscribing: the subscription reports the engine's snapshot straight
      // away, and that report asks this function which engine is current.
      subscribed = { engine: next, stop: () => undefined };
      const stop = next.subscribe((snapshot) => {
        streamingCache = snapshot;
        if (!local.isActive()) emit();
      });
      subscribed = { engine: next, stop };
    }
    return next;
  }

  function snapshot(): PlaybackSnapshot {
    if (local.isActive()) return localCache;
    return streaming() ? streamingCache : emptySnapshot;
  }

  function emit(): void {
    const next = snapshot();
    for (const listener of listeners) listener(next);
  }

  local.subscribe((next) => {
    localCache = next;
    // Always, because a local tape leaving the deck is the moment the app must go back to
    // showing the streaming one, and that is a change the local engine reports too.
    emit();
  });
  void local.getSnapshot().then((next) => {
    localCache = next;
  });
  streaming();

  const engine: RoutedEngine = {
    async start() {
      if (local.isActive()) await local.start();
      else await streaming()?.start();
    },
    async stop() {
      await local.stop();
      await streaming()?.stop();
    },
    async getSnapshot() {
      return snapshot();
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => {
        listeners.delete(listener);
      };
    },
    async play() {
      if (local.isActive()) await local.play();
      else await streaming()?.play();
    },
    async playHere() {
      if (local.isActive()) await local.playHere();
      else await streaming()?.playHere();
    },
    async pause() {
      // Both, because a pause must never leave the other source playing.
      await local.pause();
      await streaming()?.pause();
    },
    async next() {
      if (local.isActive()) await local.next();
      else await streaming()?.next();
    },
    async previous() {
      if (local.isActive()) await local.previous();
      else await streaming()?.previous();
    },
    async seek(positionMs: number) {
      if (local.isActive()) await local.seek(positionMs);
      else await streaming()?.seek(positionMs);
    },
    async setVolume(volume: number) {
      await local.setVolume(volume);
      await streaming()?.setVolume(volume);
    },
    async playTracks(ids: string[], startUri?: string) {
      if (ids.length && ids.every(isLocalId)) {
        await local.playTracks(ids, startUri);
        return;
      }
      const target = streaming();
      if (!target) return;
      await target.playTracks(ids, startUri);
    },
    async playContext(uri: string) {
      if (isLocalId(uri)) await local.playContext(uri);
      else await streaming()?.playContext(uri);
    },
    async enqueue(uri: string) {
      if (isLocalId(uri)) await local.enqueue(uri);
      else await streaming()?.enqueue(uri);
    },
    async setShuffle(on: boolean) {
      await local.setShuffle(on);
      await streaming()?.setShuffle(on);
    },
    async setRepeat(mode: Repeat) {
      await local.setRepeat(mode);
      await streaming()?.setRepeat(mode);
    },
    localActive() {
      return local.isActive();
    },
  };

  return engine;
}
