import type { PlaybackEngine, PlaybackSnapshot, Repeat, Track } from "../playback";
import { emptySnapshot, fillTrackFields, INITIAL_VOLUME } from "../playback";
import { spotifyContentUrl } from "../spotify/types";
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
const SEEK_ACK_TIMEOUT_MS = 8_000;
const SEEK_SAMPLE_TOLERANCE_MS = 1_500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finite = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const optionalFinite = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const optionalText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const repeatOf = (value: unknown): Repeat =>
  value === "all" || value === "one" ? value : "off";

const trackOf = (value: unknown): Track | null => {
  if (!isRecord(value)) return null;
  const id = optionalText(value.id);
  const title = optionalText(value.title);
  if (!id || !title) return null;
  const discNumber = optionalFinite(value.discNumber);
  // The four fields below only ever reach this mapper when the native payload
  // carries them; dropping them here made the lyrics lookup fall back to
  // title and artist alone even when they were known.
  return {
    id,
    title,
    artist: optionalText(value.artist) ?? "Unknown artist",
    primaryArtist: optionalText(value.primaryArtist),
    album: optionalText(value.album) ?? "",
    albumId: optionalText(value.albumId),
    discNumber:
      discNumber !== undefined && Number.isInteger(discNumber) && discNumber >= 1
        ? discNumber
        : undefined,
    artworkUrl: optionalText(value.artworkUrl),
    spotifyUrl: spotifyContentUrl(value.spotifyUrl),
    durationMs: Math.max(0, finite(value.durationMs, 0)),
    isrc: optionalText(value.isrc),
    popularity: optionalFinite(value.popularity),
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

export type SoloistPositionSample = {
  positionMs: number;
  timestampMs: number | null;
  speed: number;
};

export type MappedSoloistSnapshot = {
  snapshot: PlaybackSnapshot;
  endpointValidated: boolean;
  positionSample: SoloistPositionSample;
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
  const positionMs = Math.max(0, finite(value.positionMs, 0));
  const positionSample: SoloistPositionSample = {
    positionMs,
    timestampMs: optionalFinite(value.positionTimestampMs) ?? null,
    speed: Math.max(0, finite(value.positionSpeed, 1)),
  };
  const snapshot: PlaybackSnapshot = {
    connection: connectionOf(value.connection),
    activeDevice,
    pending: value.pending === true,
    playing: value.playing === true,
    track,
    positionMs,
    durationMs: Math.max(0, finite(value.durationMs, track?.durationMs ?? 0)),
    volume: Math.max(0, Math.min(1, finite(value.volume, INITIAL_VOLUME))),
    shuffle: value.shuffle === true,
    repeat: repeatOf(value.repeat),
    ...(message ? { message } : {}),
  };

  return {
    snapshot,
    endpointValidated: value.endpointValidated === true,
    positionSample,
  };
}

type Listener = (snapshot: PlaybackSnapshot) => void;

type PositionAnchor = {
  positionMs: number;
  anchoredAtMs: number;
  speed: number;
  sampleTimestampMs: number | null;
};

type PendingSeek = {
  targetMs: number;
  requestedAtMs: number;
};

const boundedPosition = (positionMs: number, durationMs: number): number =>
  Math.max(0, durationMs > 0 ? Math.min(positionMs, durationMs) : positionMs);

export function createSoloistEngine() {
  let snapshot: PlaybackSnapshot = { ...emptySnapshot, connection: "connecting" };
  let endpointValidated = false;
  let started = false;
  let stateUnlisten: (() => void) | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let starting: Promise<void> | null = null;
  let abortStartup: (() => void) | null = null;
  let stateEventVersion = 0;
  let pendingSeek: PendingSeek | null = null;
  let positionAnchor: PositionAnchor = {
    positionMs: 0,
    anchoredAtMs: Date.now(),
    speed: 0,
    sampleTimestampMs: null,
  };
  const listeners = new Set<Listener>();

  const emit = () => {
    const current = snapshot;
    listeners.forEach((listener) => listener(current));
  };

  const update = (patch: Partial<PlaybackSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    emit();
  };

  const positionAt = (nowMs = Date.now()): number => {
    const elapsedMs = snapshot.playing
      ? Math.max(0, nowMs - positionAnchor.anchoredAtMs)
      : 0;
    const projected = positionAnchor.positionMs + elapsedMs * positionAnchor.speed;
    return boundedPosition(Math.max(snapshot.positionMs, projected), snapshot.durationMs);
  };

  const setPositionAnchor = (
    positionMs: number,
    speed: number,
    sampleTimestampMs: number | null,
    nowMs: number,
    durationMs = snapshot.durationMs,
    playing = snapshot.playing,
  ) => {
    positionAnchor = {
      positionMs: boundedPosition(positionMs, durationMs),
      anchoredAtMs: nowMs,
      speed: playing ? Math.max(0, speed) : 0,
      sampleTimestampMs,
    };
  };

  const sampleAtNow = (
    sample: SoloistPositionSample,
    nowMs: number,
    durationMs: number,
    playing: boolean,
  ): number => {
    const ageMs =
      playing && sample.timestampMs !== null
        ? Math.max(0, nowMs - sample.timestampMs)
        : 0;
    return boundedPosition(sample.positionMs + ageMs * sample.speed, durationMs);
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
      const positionMs = positionAt();
      if (positionMs !== snapshot.positionMs) update({ positionMs });
    }, TICK_MS);
  };

  const receiveState = (value: SoloistStatePayload) => {
    if (value.downloading) extendStartupWait?.();
    const mapped = mapSoloistSnapshot(value);
    const nowMs = Date.now();
    const previousTrackId = snapshot.track?.id ?? null;
    const nextTrackId = mapped.snapshot.track?.id ?? null;
    const trackChanged = previousTrackId !== nextTrackId;
    const sameTrack = !trackChanged;
    const currentPositionMs = positionAt(nowMs);
    const sample = mapped.positionSample;
    const candidatePositionMs = sampleAtNow(
      sample,
      nowMs,
      mapped.snapshot.durationMs,
      mapped.snapshot.playing,
    );

    let seekAcknowledged = false;
    if (pendingSeek) {
      if (trackChanged || nowMs - pendingSeek.requestedAtMs > SEEK_ACK_TIMEOUT_MS) {
        pendingSeek = null;
      } else {
        const sampleAfterSeek =
          sample.timestampMs === null || sample.timestampMs >= pendingSeek.requestedAtMs;
        const expectedPositionMs =
          pendingSeek.targetMs +
          (mapped.snapshot.playing
            ? Math.max(0, nowMs - pendingSeek.requestedAtMs) * sample.speed
            : 0);
        seekAcknowledged =
          sampleAfterSeek &&
          Math.abs(candidatePositionMs - expectedPositionMs) <= SEEK_SAMPLE_TOLERANCE_MS;
        if (seekAcknowledged) pendingSeek = null;
      }
    }

    const waitForSeekSample = pendingSeek !== null && sameTrack;
    const sampleTimestampIsOlder =
      sample.timestampMs !== null &&
      positionAnchor.sampleTimestampMs !== null &&
      sample.timestampMs < positionAnchor.sampleTimestampMs;
    const positionIsStale =
      sameTrack &&
      !seekAcknowledged &&
      (sampleTimestampIsOlder || candidatePositionMs < currentPositionMs);

    let positionMs = candidatePositionMs;
    if (waitForSeekSample || positionIsStale) {
      positionMs = currentPositionMs;
      if (!sampleTimestampIsOlder && !waitForSeekSample) {
        setPositionAnchor(
          positionMs,
          sample.speed,
          sample.timestampMs,
          nowMs,
          mapped.snapshot.durationMs,
          mapped.snapshot.playing,
        );
      }
    } else {
      setPositionAnchor(
        positionMs,
        sample.speed,
        sample.timestampMs,
        nowMs,
        mapped.snapshot.durationMs,
        mapped.snapshot.playing,
      );
    }

    // A payload that describes the same track more thinly than the last one
    // must not strip the fields already known (isrc and its companions).
    const completedTrack = fillTrackFields(mapped.snapshot.track, snapshot.track);
    snapshot = {
      ...mapped.snapshot,
      ...(completedTrack ? { track: completedTrack } : {}),
      positionMs,
      positionAnchor: {
        positionMs: positionAnchor.positionMs,
        atMs: positionAnchor.anchoredAtMs,
        speed: positionAnchor.speed,
      },
    };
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

  const receiveEventState = (value: SoloistStatePayload) => {
    stateEventVersion += 1;
    receiveState(value);
  };

  const getStateIfUnchanged = async (): Promise<void> => {
    const eventVersion = stateEventVersion;
    const value = await soloistGetState();
    if (stateEventVersion === eventVersion) receiveState(value);
  };

  let resolveStartup: (() => void) | null = null;
  let rejectStartup: ((error: Error) => void) | null = null;

  let extendStartupWait: (() => void) | null = null;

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
      const timeOut = () =>
        finish(
          new Error("Soloist did not validate its local endpoint before the startup timeout."),
        );
      let timer = setTimeout(timeOut, START_TIMEOUT_MS);
      // A first download can take minutes. While it is happening the wait is
      // extended rather than allowed to expire into the SDK fallback.
      extendStartupWait = () => {
        clearTimeout(timer);
        timer = setTimeout(timeOut, START_TIMEOUT_MS);
      };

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
        const unlisten = await onSoloistState(receiveEventState);
        stateUnlisten = unlisten;

        await getStateIfUnchanged();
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
          await getStateIfUnchanged();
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
          pendingSeek = null;
          snapshot = { ...emptySnapshot, connection: "error", message };
          positionAnchor = {
            positionMs: 0,
            anchoredAtMs: Date.now(),
            speed: 0,
            sampleTimestampMs: null,
          };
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
      pendingSeek = null;
      await soloistStop();
      snapshot = { ...emptySnapshot, connection: "signed-out" };
      positionAnchor = {
        positionMs: 0,
        anchoredAtMs: Date.now(),
        speed: 0,
        sampleTimestampMs: null,
      };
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
    seek: async (positionMs) => {
      const targetMs = Math.max(0, Math.round(positionMs));
      const nowMs = Date.now();
      const previousPositionMs = positionAt(nowMs);
      const previousAnchor = { ...positionAnchor };
      const seekIntent: PendingSeek = {
        targetMs,
        requestedAtMs: nowMs,
      };
      pendingSeek = seekIntent;
      setPositionAnchor(
        targetMs,
        snapshot.playing ? positionAnchor.speed : 0,
        nowMs,
        nowMs,
        snapshot.durationMs,
        snapshot.playing,
      );
      snapshot = { ...snapshot, positionMs: targetMs };
      emit();
      try {
        await command("seek", { position_ms: targetMs });
      } catch (error) {
        if (pendingSeek === seekIntent) {
          pendingSeek = null;
          positionAnchor = previousAnchor;
          snapshot = { ...snapshot, positionMs: previousPositionMs };
          emit();
        }
        throw error;
      }
    },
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
