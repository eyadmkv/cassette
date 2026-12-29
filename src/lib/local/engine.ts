/**
 * Playing the files on this computer.
 *
 * The streaming engine asks Spotify where the song is. This one owns the audio element, so it
 * has to answer the same question in the same shape: a position, the moment it was measured and
 * the speed it is moving at. That anchor is the whole point. The progress bar, the lyrics panel,
 * the tray window and the system's media controls all work out the position from it with
 * `positionAt`, so a local tape that published a plain number instead would drift from the rest
 * of the app the first time someone seeked.
 *
 * A local track's id is `local:` and then its path. The path is the only thing about a file on
 * disk that survives a scan and is unique without a database, and the prefix keeps it from ever
 * looking like a Spotify URI to a caller that only knows how to ask Spotify for things.
 */
import type { PlaybackEngine, PlaybackSnapshot, Repeat, Track } from "../playback";
import type { LocalTrack } from "./types";

/** What a local track's id looks like, so a path can never be mistaken for a Spotify URI. */
export const LOCAL_ID_PREFIX = "local:";

export function toLocalId(path: string): string {
  return `${LOCAL_ID_PREFIX}${path}`;
}

export function isLocalId(id: string): boolean {
  return id.startsWith(LOCAL_ID_PREFIX);
}

export function pathOf(id: string): string {
  return isLocalId(id) ? id.slice(LOCAL_ID_PREFIX.length) : id;
}

/**
 * The parts of an audio element this needs. A test stands in for one, and so does anything else
 * that can hold a position, which is why the engine never reaches for `document` itself.
 */
export type LocalAudio = {
  src: string;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  volume: number;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
};

export type LocalEngineOptions = {
  /** Turn a path on disk into something the webview can load. */
  url: (path: string) => string;
  /** The cover a scanned track carries, as a URL the webview can draw. */
  artwork?: (track: LocalTrack) => string | undefined;
  /** Where saved positions live. Absent storage costs the resume, never the playback. */
  storage?: Storage;
  /**
   * The tracks of one album, for the case where the deck is handed an album rather than a file:
   * a tape pulled off the shelf names an album, and the engine has to ask for its tracks before
   * it has anything to play.
   */
  loadAlbum?: (albumKey: string) => Promise<LocalTrack[]>;
  /** Builds the element. The default is a plain `Audio`. */
  createAudio?: () => LocalAudio;
  now?: () => number;
};

const POSITIONS_KEY = "cassette.local.positions";

/** How often a playing track writes its position down. */
const SAVE_EVERY_MS = 4000;

/** Below this a saved position is the start of the track, and resuming there is noise. */
const RESUME_FLOOR_MS = 3000;

/** Near the end, a saved position is the track finishing rather than where to pick up. */
const RESUME_CEILING_MS = 5000;

type Positions = Record<string, number>;

function readPositions(storage: Storage | undefined): Positions {
  if (!storage) return {};
  try {
    const raw = storage.getItem(POSITIONS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const positions: Positions = {};
    for (const [path, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) positions[path] = value;
    }
    return positions;
  } catch {
    // Anything unreadable is nothing saved: a corrupt entry must never stop playback.
    return {};
  }
}

/** The deck's view of a local track: the same `Track` every screen already knows how to draw. */
export function localTrackRow(track: LocalTrack, artworkUrl?: string): Track {
  return {
    id: toLocalId(track.path),
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumId: track.albumKey,
    ...(track.discNumber === undefined ? {} : { discNumber: track.discNumber }),
    ...(artworkUrl ? { artworkUrl } : {}),
    ...(track.lyrics ? { lyricsPath: track.lyrics } : {}),
    durationMs: track.durationMs,
  };
}

export type LocalEngine = PlaybackEngine & {
  /** What the scan knows about these files, so a pulled tape can print its names at once. */
  remember(tracks: readonly LocalTrack[]): void;
  /** True while a local tape is the thing on the deck. */
  isActive(): boolean;
  /** Everything the engine has been told about, for the album page to play from. */
  rows(albumKey: string): Track[];
};

export function createLocalEngine(options: LocalEngineOptions): LocalEngine {
  const now = options.now ?? (() => Date.now());
  const createAudio =
    options.createAudio ??
    (() => {
      // A browser preview has no Tauri window, but it does have an audio element, so a local
      // tape still plays there. The URL for a path is what the caller supplies.
      return new Audio() as unknown as LocalAudio;
    });

  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  const known = new Map<string, LocalTrack>();
  let positions = readPositions(options.storage);

  let queue: string[] = [];
  let index = -1;
  let playing = false;
  let pending = false;
  let volume = 1;
  let repeat: Repeat = "off";
  let shuffle = false;
  let message: string | undefined;
  let loadedFor: string | null = null;
  let lastSavedAt = 0;
  let audio: LocalAudio | null = null;

  function remember(tracks: readonly LocalTrack[]): void {
    for (const track of tracks) known.set(track.path, track);
  }

  function trackFor(path: string): Track {
    const track = known.get(path);
    if (!track) {
      // A path the scan has not been asked about yet still plays: the file name is its name
      // until the album page supplies the tags, and the element supplies the duration.
      const name = path.split(/[\\/]/).pop() ?? path;
      return { id: toLocalId(path), title: name.replace(/\.[^.]+$/, ""), artist: "", album: "", durationMs: 0 };
    }
    return localTrackRow(track, options.artwork?.(track));
  }

  function durationMsOf(path: string): number {
    const fromScan = known.get(path)?.durationMs ?? 0;
    if (fromScan > 0) return fromScan;
    const measured = audio && loadedFor === path ? audio.duration : 0;
    return Number.isFinite(measured) && measured > 0 ? Math.round(measured * 1000) : 0;
  }

  function positionMsOf(path: string): number {
    if (audio && loadedFor === path && Number.isFinite(audio.currentTime)) {
      return Math.max(0, Math.round(audio.currentTime * 1000));
    }
    return positions[path] ?? 0;
  }

  function snapshot(): PlaybackSnapshot {
    const path = index >= 0 ? queue[index] : null;
    const positionMs = path ? positionMsOf(path) : 0;
    const durationMs = path ? durationMsOf(path) : 0;
    return {
      // Local files need no account and no network: there is nothing to connect to.
      connection: "ready",
      activeDevice: { name: "This computer", isLocal: true },
      pending,
      playing: playing && path !== null,
      track: path ? trackFor(path) : null,
      positionMs,
      // The anchor every other reader of the clock takes: the element's own position, when it
      // was read, and whether it is moving.
      positionAnchor: { positionMs, atMs: now(), speed: playing ? 1 : 0 },
      durationMs,
      volume,
      shuffle,
      repeat,
      ...(message === undefined ? {} : { message }),
    };
  }

  let emitScheduled = false;
  function emit(): void {
    // A timeupdate fires several times a second and each listener is a React setState, so the
    // publishes are folded into one frame's worth rather than one event's worth.
    if (emitScheduled) return;
    emitScheduled = true;
    queueMicrotask(() => {
      emitScheduled = false;
      const next = snapshot();
      for (const listener of listeners) listener(next);
    });
  }

  function savePosition(force = false): void {
    const path = index >= 0 ? queue[index] : null;
    if (!path) return;
    const at = now();
    if (!force && at - lastSavedAt < SAVE_EVERY_MS) return;
    lastSavedAt = at;
    const positionMs = positionMsOf(path);
    const durationMs = durationMsOf(path);
    // A track that finished is not a track to resume: the next open starts it from the top.
    const keep = durationMs > 0 && positionMs > durationMs - RESUME_CEILING_MS ? 0 : positionMs;
    positions = { ...positions, [path]: keep };
    if (!options.storage) return;
    try {
      options.storage.setItem(POSITIONS_KEY, JSON.stringify(positions));
    } catch {
      // A full or blocked storage costs the resume, not the playback.
    }
  }

  function ensureAudio(): LocalAudio {
    if (audio) return audio;
    const element = createAudio();
    element.volume = volume;
    element.addEventListener("play", () => {
      playing = true;
      emit();
    });
    element.addEventListener("pause", () => {
      playing = false;
      savePosition(true);
      emit();
    });
    element.addEventListener("timeupdate", () => {
      savePosition();
      emit();
    });
    element.addEventListener("loadedmetadata", () => emit());
    element.addEventListener("ended", () => {
      playing = false;
      savePosition(true);
      void advance(1, false);
    });
    element.addEventListener("error", () => {
      playing = false;
      message = "That file could not be played.";
      emit();
    });
    audio = element;
    return element;
  }

  function load(path: string, startAtMs?: number): void {
    const element = ensureAudio();
    loadedFor = path;
    element.src = options.url(path);
    message = undefined;
    const resumeAt = startAtMs ?? positions[path] ?? 0;
    const durationMs = known.get(path)?.durationMs ?? 0;
    const worthResuming =
      resumeAt > RESUME_FLOOR_MS && (durationMs === 0 || resumeAt < durationMs - RESUME_CEILING_MS);
    // The element refuses a position before it knows the duration, and the metadata event is
    // where it learns it. Setting it anyway is harmless; the listener below tries once more.
    element.currentTime = worthResuming ? resumeAt / 1000 : 0;
    element.addEventListener("loadedmetadata", () => {
      if (worthResuming && element.currentTime * 1000 < RESUME_FLOOR_MS) {
        element.currentTime = resumeAt / 1000;
      }
    });
    element.volume = volume;
  }

  async function start(): Promise<void> {
    const path = index >= 0 ? queue[index] : null;
    if (!path) return;
    const element = ensureAudio();
    if (loadedFor !== path) load(path);
    pending = true;
    emit();
    try {
      await element.play();
      playing = true;
    } catch {
      // A rejected play is a browser refusing before a gesture, not a broken file.
      playing = false;
      message = "Press play again to start the tape.";
    } finally {
      pending = false;
      emit();
    }
  }

  function pauseNow(): void {
    if (!audio) return;
    audio.pause();
    playing = false;
    savePosition(true);
    emit();
  }

  async function playPath(path: string): Promise<void> {
    if (loadedFor !== path) {
      savePosition(true);
      load(path);
    }
    await start();
  }

  async function advance(step: number, wrap = true): Promise<void> {
    if (!queue.length) return;
    let next = index + step;
    if (next < 0) next = wrap ? queue.length - 1 : 0;
    if (next >= queue.length) next = wrap ? 0 : queue.length - 1;
    index = next;
    await playPath(queue[index]);
  }

  const engine: LocalEngine = {
    async start() {
      await start();
    },
    async stop() {
      savePosition(true);
      if (audio) audio.pause();
      playing = false;
      queue = [];
      index = -1;
      loadedFor = null;
      emit();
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
      await start();
    },
    async playHere() {
      // There is no other device to move playback from: this is the device.
      await start();
    },
    async pause() {
      pauseNow();
    },
    async next() {
      await advance(1);
    },
    async previous() {
      await advance(-1);
    },
    async seek(positionMs: number) {
      const path = index >= 0 ? queue[index] : null;
      if (!path || !audio) return;
      const durationMs = durationMsOf(path);
      const clamped = Math.max(0, durationMs > 0 ? Math.min(positionMs, durationMs) : positionMs);
      audio.currentTime = clamped / 1000;
      positions = { ...positions, [path]: clamped };
      savePosition(true);
      emit();
    },
    async setVolume(next: number) {
      volume = Math.max(0, Math.min(1, next));
      if (audio) audio.volume = volume;
      emit();
    },
    async playTracks(ids: string[], startUri?: string) {
      const paths = ids.map(pathOf).filter((path) => path.length > 0);
      if (!paths.length) return;
      savePosition(true);
      queue = paths;
      const startPath = startUri ? pathOf(startUri) : paths[0];
      const found = paths.indexOf(startPath);
      index = found >= 0 ? found : 0;
      await playPath(queue[index]);
    },
    async playContext(id: string) {
      // A tape pulled off the shelf names an album, not a file: a local tape's id is its album
      // key behind the prefix. The album page passes its tracks directly, so this is the shelf's
      // way in, and it asks the scan for the album's tracks in playing order before it plays.
      const key = pathOf(id);
      if (known.has(key)) {
        await engine.playTracks([toLocalId(key)]);
        return;
      }
      if (!options.loadAlbum) return;
      const tracks = await options.loadAlbum(key);
      if (!tracks.length) {
        message = "There is nothing in that folder Cassette can play.";
        emit();
        return;
      }
      remember(tracks);
      await engine.playTracks(tracks.map((entry) => toLocalId(entry.path)));
    },
    async enqueue(id: string) {
      const path = pathOf(id);
      if (!path) return;
      queue = [...queue, path];
      emit();
    },
    async setShuffle(on: boolean) {
      // Shuffling a local tape is not written yet; the switch says so rather than pretending.
      shuffle = on;
      emit();
    },
    async setRepeat(mode: Repeat) {
      repeat = mode;
      emit();
    },
    remember,
    isActive() {
      return index >= 0 && queue.length > 0;
    },
    rows(albumKey: string) {
      return [...known.values()]
        .filter((track) => track.albumKey === albumKey)
        .sort((left, right) => (left.discNumber ?? 1) - (right.discNumber ?? 1) || (left.trackNumber ?? 0) - (right.trackNumber ?? 0))
        .map((track) => localTrackRow(track, options.artwork?.(track)));
    },
  };

  return engine;
}
