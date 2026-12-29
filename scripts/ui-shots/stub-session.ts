/**
 * A session that is already connected and already playing, so the app screen can show the deck
 * in its playing state. Only the session is replaced: the App, the deck, the label, the lyrics
 * panel and every stylesheet are the real ones.
 */
import { emptySnapshot, type PlaybackEngine, type PlaybackSnapshot, type Track } from "../../src/lib/playback";
import type { AuthState } from "../../src/lib/session";
import type { Catalog } from "../../src/lib/spotify/catalog";
import { shotTrack } from "./shot-tracks";

const ARTWORK = "./fixtures/cover-2.jpg";

// The probe track stays the default: its long title is what the label has to survive, and the
// app screen is gated on that label still carrying its sung line.
const track: Track = {
  id: "spotify:track:probe",
  title: "Kicking around on a piece of ground in your hometown",
  artist: "Probe artist with a name long enough to reach the edge of the label",
  album: "Probe album",
  albumId: "spotify:album:probe",
  artworkUrl: ARTWORK,
  durationMs: 240_000,
};

// The record a shot asked for, when it asked for one; otherwise the probe track.
const playing: Track = shotTrack() ?? track;

const snapshot: PlaybackSnapshot = {
  ...emptySnapshot,
  connection: "ready",
  playing: true,
  track: playing,
  positionMs: 9_000,
  positionAnchor: { positionMs: 9_000, atMs: Date.now(), speed: 1 },
  durationMs: playing.durationMs,
  volume: 0.7,
};

const noop = async () => undefined;

/**
 * The deck's motion cannot be judged from a still, so a capture script drives this stub:
 * `window.__deckPlayback({ positionMs, playing })` moves the tape and tells the app, the way
 * the engine would. Nothing in the app reads this; it exists for the harness only.
 */
const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
let live = snapshot;
if (typeof window !== "undefined") {
  (window as unknown as { __deckPlayback?: (patch: Partial<PlaybackSnapshot>) => void }).__deckPlayback = (
    patch,
  ) => {
    live = { ...live, ...patch };
    for (const listener of listeners) listener(live);
  };
}

const engine: PlaybackEngine = {
  start: noop,
  stop: noop,
  getSnapshot: async () => live,
  subscribe: (listener) => {
    listeners.add(listener);
    listener(live);
    return () => {
      listeners.delete(listener);
    };
  },
  play: noop,
  playHere: noop,
  pause: noop,
  next: noop,
  previous: noop,
  seek: noop,
  setVolume: noop,
  playTracks: noop,
  playContext: noop,
  enqueue: noop,
  setShuffle: noop,
  setRepeat: noop,
};

const auth: AuthState = { phase: "ready", clientId: "0123456789abcdef0123456789abcdef", engine: "sdk" };

export function createSession() {
  return {
    subscribe(listener: (state: AuthState) => void) {
      listener(auth);
      return () => undefined;
    },
    state: () => auth,
    getPlaybackEngine: () => engine,
    // The app asks this of a real session; the stub answers for a library it may change.
    getCanModifyLibrary: () => true,
    getCatalog: (): Catalog | null => null,
    // The app asks whether it may change the library before it draws anything; a stub that does not
    // answer throws on mount and the screen photographs blank instead of failing loudly.
    getCanModifyLibrary: () => true,
    start: noop,
    connect: noop,
    cancel: noop,
    disconnect: noop,
    reset: noop,
    saveClientId: async () => true,
  };
}
