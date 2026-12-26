import type { PlaybackEngine, PlaybackSnapshot, Repeat, Track } from "../playback";
import { emptySnapshot } from "../playback";
import {
  onSoloistState,
  soloistGetState,
  soloistSend,
  soloistStart,
  soloistStop,
  type SoloistStatePayload,
} from "../native";

const START_TIMEOUT_MS = 35_000;
const TICK_MS = 1_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finite = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const optionalText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const repeatOf = (value: unknown): Repeat =>
  value === "all" || value === "one" ? value : "off";

const trackOf = (value: unknown): Track | null => {
  if (!isRecord(value)) return null;
  const id = optionalText(value.id);
  const title = optionalText(value.title);
  if (!id || !title) return null;
  return {
    id,
    title,
    artist: optionalText(value.artist) ?? "Unknown artist",
    album: optionalText(value.album) ?? "",
    albumId: optionalText(value.albumId),
    artworkUrl: optionalText(value.artworkUrl),
    durationMs: Math.max(0, finite(value.durationMs, 0)),
  };
};

const connectionOf = (value: unknown): PlaybackSnapshot["connection"] => {
  switch (value) {
    case "unconfigured":
    case "signed-out":
    case "authorizing":
    case "connecting":
    case "ready":
    case "error":
      return value;
    default:
      return "error";
  }
};

export type MappedSoloistSnapshot = {
  snapshot: PlaybackSnapshot;
  endpointValidated: boolean;
};

export function mapSoloistSnapshot(raw: unknown): MappedSoloistSnapshot {
  const value = isRecord(raw) ? raw : {};
  const device = isRecord(value.activeDevice) ? value.activeDevice : null;
  const deviceName = optionalText(device?.name);
  const activeDevice = deviceName
    ? { name: deviceName, isLocal: deviceName.toLocaleLowerCase() === "cassette" }
    : null;
  const track = trackOf(value.track);
  const message = optionalText(value.message);
  const snapshot: PlaybackSnapshot = {
    connection: connectionOf(value.connection),
    activeDevice,
    pending: value.pending === true,
    playing: value.playing === true,
    track,
    positionMs: Math.max(0, finite(value.positionMs, 0)),
    durationMs: Math.max(0, finite(value.durationMs, track?.durationMs ?? 0)),
    volume: Math.max(0, Math.min(1, finite(value.volume, 1))),
    shuffle: value.shuffle === true,
    repeat: repeatOf(value.repeat),
    ...(message ? { message } : {}),
  };

  return {
    snapshot,
    endpointValidated: value.endpointValidated === true,
  };
}

type Listener = (snapshot: PlaybackSnapshot) => void;

export function createSoloistEngine() {
  let snapshot: PlaybackSnapshot = { ...emptySnapshot, connection: "connecting" };
  let endpointValidated = false;
  let started = false;
  let stateUnlisten: (() => void) | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let starting: Promise<void> | null = null;
  let abortStartup: (() => void) | null = null;
  const listeners = new Set<Listener>();

  const emit = () => {
    const current = snapshot;
    listeners.forEach((listener) => listener(current));
  };

  const update = (patch: Partial<PlaybackSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    emit();
  };

  const stopTicker = () => {
    if (ticker !== undefined) {
      clearInterval(ticker);
      ticker = undefined;
    }
  };

  const startTicker = () => {
    if (ticker !== undefined) return;
    ticker = setInterval(() => {
      if (!snapshot.playing || !snapshot.durationMs) return;
      const positionMs = Math.min(snapshot.positionMs + 1_000, snapshot.durationMs);
      if (positionMs !== snapshot.positionMs) update({ positionMs });
    }, TICK_MS);
  };

  const receiveState = (value: SoloistStatePayload) => {
    const mapped = mapSoloistSnapshot(value);
    snapshot = mapped.snapshot;
    endpointValidated = mapped.endpointValidated;
    if (snapshot.playing) startTicker();
    else stopTicker();
    emit();
    if (endpointValidated) {
      resolveStartup?.();
    } else if (snapshot.connection === "error") {
      rejectStartup?.(new Error(snapshot.message ?? "Soloist could not start."));
    }
  };

  let resolveStartup: (() => void) | null = null;
  let rejectStartup: ((error: Error) => void) | null = null;

  const waitForEndpoint = (signal: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolveStartup = null;
        rejectStartup = null;
        if (error) reject(error);
        else resolve();
      };
      const onAbort = () => finish(new Error("Soloist startup was cancelled."));
      const timer = setTimeout(
        () => finish(new Error("Soloist did not validate its local endpoint before the startup timeout.")),
        START_TIMEOUT_MS,
      );

      resolveStartup = () => finish();
      rejectStartup = (error) => finish(error);
      signal.addEventListener("abort", onAbort, { once: true });

      if (signal.aborted) onAbort();
      else if (endpointValidated) finish();
      else if (snapshot.connection === "error") {
        finish(new Error(snapshot.message ?? "Soloist could not start."));
      }
    });

  const command = async (
    name: string,
    fields: Record<string, unknown> = {},
  ): Promise<void> => {
    if (!started || !endpointValidated) {
      throw new Error("Soloist is not connected.");
    }
    if (snapshot.connection !== "ready") {
      throw new Error("Connect Spotify to the Cassette device before controlling playback.");
    }
    await soloistSend({ type: "command", command: name, ...fields });
  };

  const engine: PlaybackEngine = {
    async start() {
      if (started) return;
      if (starting) return starting;

      const controller = new AbortController();
      abortStartup = () => controller.abort();
      starting = (async () => {
        const unlisten = await onSoloistState(receiveState);
        stateUnlisten = unlisten;

        receiveState(await soloistGetState());
        if (endpointValidated) {
          started = true;
          if (snapshot.connection === "ready") {
            await soloistSend({ type: "command", command: "get_state" }).catch(() => undefined);
          }
          return;
        }
        if (snapshot.connection === "error") {
          throw new Error(snapshot.message ?? "Soloist could not start.");
        }
        if (snapshot.connection === "signed-out") {
          await soloistStart();
          receiveState(await soloistGetState());
        }
        await waitForEndpoint(controller.signal);
        started = true;
        if (snapshot.connection === "ready") {
          await soloistSend({ type: "command", command: "get_state" }).catch(() => undefined);
        }
      })()
        .catch(async (error: unknown) => {
          const message =
            error instanceof Error ? error.message : "Cassette could not connect to Soloist.";
          stateUnlisten?.();
          stateUnlisten = null;
          snapshot = { ...emptySnapshot, connection: "error", message };
          emit();
          throw error;
        })
        .finally(() => {
          starting = null;
          abortStartup = null;
        });

      return starting;
    },

    async stop() {
      abortStartup?.();
      await starting?.catch(() => undefined);
      stopTicker();
      stateUnlisten?.();
      stateUnlisten = null;
      started = false;
      endpointValidated = false;
      await soloistStop();
      snapshot = { ...emptySnapshot, connection: "signed-out" };
      emit();
    },

    async getSnapshot() {
      return { ...snapshot };
    },

    subscribe(listener) {
      listeners.add(listener);
      listener({ ...snapshot });
      return () => listeners.delete(listener);
    },

    play: () => command("play"),
    playHere: () => command("activate"),
    pause: () => command("pause"),
    next: () => command("skip_next"),
    previous: () => command("skip_prev"),
    seek: (positionMs) =>
      command("seek", { position_ms: Math.max(0, Math.round(positionMs)) }),
    setVolume: (volume) =>
      command("set_volume", { volume: Math.max(0, Math.min(100, Math.round(volume * 100))) }),

    async playTracks(uris, startUri) {
      if (!uris.length) return;
      const ordered = [...uris];
      const selected = startUri ? ordered.indexOf(startUri) : 0;
      if (selected > 0) ordered.push(...ordered.splice(0, selected));
      await command("play", { uri: ordered[0] });
      for (const uri of ordered.slice(1)) {
        await command("add_to_queue", { uri });
      }
    },

    playContext: (uri) => command("play", { uri }),
    enqueue: (uri) => command("add_to_queue", { uri }),
    setShuffle: (on) => command("set_shuffle", { enabled: on }),

    async setRepeat(mode) {
      if (mode === "all") {
        await command("set_repeat_track", { enabled: false });
        await command("set_repeat_context", { enabled: true });
        return;
      }
      if (mode === "one") {
        await command("set_repeat_context", { enabled: false });
        await command("set_repeat_track", { enabled: true });
        return;
      }
      await command("set_repeat_track", { enabled: false });
      await command("set_repeat_context", { enabled: false });
    },
  };

  return {
    engine,
    async dispose() {
      await engine.stop();
      listeners.clear();
    },
  };
}

export type SoloistEngineRuntime = ReturnType<typeof createSoloistEngine>;
