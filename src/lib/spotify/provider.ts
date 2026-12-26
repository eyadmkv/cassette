/**
 * The Spotify playback provider.
 *
 * Design rules this file exists to enforce:
 *  - Player commands follow Spotify's currently active device ID when one exists.
 *    The SDK's own ID is only a fallback when Spotify reports no active device.
 *  - Any active device named Cassette is treated as Cassette for the UI, even if
 *    Spotify has re-registered it with an ID different from the SDK's last ID.
 *  - Nothing reports playing when nothing is playing.
 *  - A command is serialized and bounded so concurrent controls cannot race.
 *  - An explicit "Play here instead" transfers playback to Cassette's SDK device.
 */
import type {
  PlaybackEngine,
  PlaybackSnapshot,
  Repeat,
  Track,
} from "../playback";
import { emptySnapshot } from "../playback";
import { query, SpotifyApiError, type Api } from "./api";
import { startSdkPlayer, type PlayerErrorKind, type SdkHandle, type SdkState } from "./player";
import type { TokenSource } from "./auth";

const REPEATS: Repeat[] = ["off", "all", "one"];

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error("Playback command was interrupted."));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("Playback command was interrupted."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

export type ProviderTimings = {
  /** How long a command waits for the SDK to hand back a device id. */
  readyTimeoutMs: number;
  /** How many times a command is re-issued after a transfer. */
  transferTries: number;
  /** The wait after the first transfer; it grows by the same amount on each try. */
  transferDelayMs: number;
  /** How long a skip we issued may still be reported back as paused. */
  skipWatchMs: number;
  /** Maximum time an active command may wait for Spotify before it is aborted. */
  commandTimeoutMs: number;
};

export const DEFAULT_TIMINGS: ProviderTimings = {
  readyTimeoutMs: 8_000,
  transferTries: 2,
  transferDelayMs: 400,
  skipWatchMs: 2_500,
  commandTimeoutMs: 15_000,
};

const COMMAND_DEVICE_CACHE_TTL_MS = 2 * 60_000;

/**
 * Spotify's API calls these states context and track; the interface calls them
 * all and one. Sending the interface names asks for a state that does not exist,
 * and repeat stays off without an error.
 */
export const apiRepeat = (mode: Repeat): "off" | "context" | "track" =>
  mode === "all" ? "context" : mode === "one" ? "track" : "off";

type SpotifyPlayback = {
  is_playing?: boolean;
  progress_ms?: number;
  device?: {
    id?: string | null;
    name?: string | null;
    volume_percent?: number;
  } | null;
  shuffle_state?: boolean;
  repeat_state?: string;
};

const isCassetteDevice = (name?: string | null): boolean =>
  name?.trim().toLowerCase() === "cassette";

const activeDeviceId = (playback: SpotifyPlayback | null): string | null => {
  const id = playback?.device?.id;
  if (typeof id !== "string") return null;
  return id.trim() || null;
};

type CommandDeviceCache = {
  deviceId: string;
  /** The active ID Spotify reported when this value was resolved; null means none. */
  activeId: string | null;
  expiresAt: number;
};

const trackOf = (state: SdkState | null): Track | null => {
  const current = state?.track_window?.current_track;
  if (!current?.uri || !current.name) return null;
  const images = current.album?.images ?? [];
  const artwork = images.slice().sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url;
  return {
    id: current.uri,
    title: current.name,
    artist: (current.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown artist",
    album: current.album?.name ?? "",
    albumId: current.album?.uri,
    artworkUrl: artwork,
    durationMs: current.duration_ms ?? 0,
  };
};

/** Pure mapping from an SDK state to the interface's snapshot fields. */
export function mapSdkState(state: SdkState | null): Partial<PlaybackSnapshot> {
  if (!state) return { playing: false };
  return {
    playing: !state.paused,
    track: trackOf(state),
    positionMs: state.position ?? 0,
    durationMs: state.duration ?? 0,
    repeat: REPEATS[state.repeat_mode ?? 0] ?? "off",
    shuffle: Boolean(state.shuffle),
  };
}

/**
 * Start a list at a chosen track. Spotify plays the list in the order it is sent,
 * so the start track is moved to the front and the rest follows in context order.
 * An id that is not in the list leaves the order alone instead of silently
 * dropping every track but one.
 */
export function orderFrom(uris: string[], startUri?: string): string[] {
  if (!startUri) return [...uris];
  const index = uris.indexOf(startUri);
  if (index <= 0) return [...uris];
  return [...uris.slice(index), ...uris.slice(0, index)];
}

const messageFor = (kind: PlayerErrorKind, detail: string): string => {
  switch (kind) {
    case "account_error":
      return "Spotify will not stream to Cassette on this account. Spotify Premium is required for Cassette to play music itself.";
    case "authentication_error":
      return `Cassette lost its Spotify session. Connect again in Settings. (${detail})`;
    case "initialization_error":
      return `Cassette's player could not start in this window. (${detail})`;
    case "playback_error":
      return `Cassette could not play audio: ${detail}`;
  }
};

/** What the app says when Spotify will not hand playback over at all. */
export const HANDOVER_FAILED =
  "Spotify would not hand playback to Cassette. Check that this Spotify account has Premium and that no other device is playing, then try again.";

/** What the app says when the SDK never produced a device to command. */
export const NO_DEVICE_YET =
  "Cassette's player has not registered with Spotify yet. It is still trying; check your connection and press play again.";

export type SpotifyProviderOptions = {
  tokens: TokenSource;
  api: Api;
  pollMs?: number;
  timings?: Partial<ProviderTimings>;
};

export function createSpotifyEngine(options: SpotifyProviderOptions) {
  const pollMs = options.pollMs ?? 15_000;
  const timings: ProviderTimings = { ...DEFAULT_TIMINGS, ...options.timings };
  let snapshot: PlaybackSnapshot = { ...emptySnapshot, connection: "connecting" };
  let ownDeviceId: string | null = null;
  let commandDeviceCache: CommandDeviceCache | null = null;
  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  let sdk: SdkHandle | null = null;
  /** The start that is in flight, so a second caller joins it instead of adding a player. */
  let starting: Promise<void> | null = null;
  /** Bumped by every start and every teardown; a late handle from an older one is dropped. */
  let generation = 0;
  let ticker: number | undefined;
  let poller: number | undefined;
  let disposed = false;
  /** Callers waiting for the SDK to hand back a device id. */
  let readyWaiters: (() => void)[] = [];
  /** Commands run in FIFO order, including queue wait in the pending UI state. */
  let queue: Promise<unknown> = Promise.resolve();
  let commandEpoch = 0;
  let pendingCommands = 0;
  let activeCommand: AbortController | null = null;
  /** Set while a skip we issued may still be reported back as paused. */
  let skipWatch: { until: number } | null = null;

  const emit = () => {
    const current = snapshot;
    listeners.forEach((listener) => listener(current));
  };

  const update = (patch: Partial<PlaybackSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    emit();
  };

  const invalidateCommandDeviceCache = () => {
    commandDeviceCache = null;
  };

  const cacheCommandDevice = (deviceId: string, activeId: string | null) => {
    commandDeviceCache = {
      deviceId,
      activeId,
      expiresAt: Date.now() + COMMAND_DEVICE_CACHE_TTL_MS,
    };
  };

  /** A fresh API observation invalidates cached routing when the active ID changed. */
  const observeCommandDevice = (playback: SpotifyPlayback | null) => {
    if (!commandDeviceCache) return;
    const activeId = activeDeviceId(playback);
    if ((playback?.device && !activeId) || activeId !== commandDeviceCache.activeId) {
      invalidateCommandDeviceCache();
      return;
    }
    commandDeviceCache.expiresAt = Date.now() + COMMAND_DEVICE_CACHE_TTL_MS;
  };

  const stopTicker = () => {
    if (ticker !== undefined) {
      window.clearInterval(ticker);
      ticker = undefined;
    }
  };

  /** Advance the counter between SDK events so the reels and the time do not jump. */
  const startTicker = () => {
    if (ticker !== undefined) return;
    ticker = window.setInterval(() => {
      if (!snapshot.playing || !snapshot.durationMs) return;
      const next = Math.min(snapshot.positionMs + 1000, snapshot.durationMs);
      if (next !== snapshot.positionMs) update({ positionMs: next });
    }, 1000);
  };

  const stopPoller = () => {
    if (poller !== undefined) {
      window.clearInterval(poller);
      poller = undefined;
    }
  };

  const currentPlayback = async (signal?: AbortSignal): Promise<SpotifyPlayback | null> => {
    try {
      return (await options.api.get("/me/player", signal)) as SpotifyPlayback | null;
    } catch (error) {
      if (error instanceof SpotifyApiError && error.kind === "device") {
        invalidateCommandDeviceCache();
      }
      // Spotify may use 404 when no device is currently active. That is the one
      // condition under which command targeting may fall back to the SDK's ID.
      if (error instanceof SpotifyApiError && error.kind === "device" && error.status === 404) {
        return null;
      }
      throw error;
    }
  };

  const applyPlaybackSnapshot = (playback: SpotifyPlayback | null) => {
    const activeId = activeDeviceId(playback);
    const hasActiveDevice = playback?.device !== null && playback?.device !== undefined;
    if (!hasActiveDevice) {
      update({
        activeDevice: snapshot.playing && ownDeviceId ? { name: "Cassette", isLocal: true } : null,
      });
      return;
    }

    const name = playback.device?.name?.trim() || "another device";
    const isLocal = activeId === ownDeviceId || isCassetteDevice(name);
    const activeDevice = { name, isLocal };
    if (isLocal) {
      update({
        activeDevice,
        playing: Boolean(playback?.is_playing),
        positionMs:
          typeof playback?.progress_ms === "number" ? playback.progress_ms : snapshot.positionMs,
        shuffle: Boolean(playback?.shuffle_state),
        volume:
          typeof playback?.device?.volume_percent === "number"
            ? playback.device.volume_percent / 100
            : snapshot.volume,
      });
      return;
    }

    update({
      activeDevice,
      playing: Boolean(playback?.is_playing),
      positionMs: playback?.progress_ms ?? 0,
      shuffle: Boolean(playback?.shuffle_state),
    });
  };

  /** Read Spotify's current active device; the SDK ID is not authoritative here. */
  const refresh = async () => {
    if (disposed) return;
    try {
      const playback = await currentPlayback();
      if (disposed) return;
      observeCommandDevice(playback);
      applyPlaybackSnapshot(playback);
    } catch (error) {
      if (error instanceof SpotifyApiError && error.kind === "auth") {
        update({ connection: "error", message: error.message, activeDevice: null });
      } else {
        // Do not leave a stale external-device banner visible when the API read failed.
        update({ activeDevice: null });
      }
    }
  };

  const startPolling = () => {
    if (poller !== undefined) return;
    poller = window.setInterval(() => {
      // A rate limit is the one thing a poll must not spend. The next tick after the
      // cooldown is the one that asks.
      if (options.api.limitedForMs() > 0) return;
      void refresh();
    }, pollMs);
  };

  const stopPlayer = () => {
    // Invalidate any start that is still in flight: its handle is disconnected when
    // it arrives instead of being left registered at Spotify with nobody holding it.
    generation += 1;
    commandEpoch += 1;
    invalidateCommandDeviceCache();
    activeCommand?.abort();
    activeCommand = null;
    pendingCommands = 0;
    settleReady();
    stopTicker();
    stopPoller();
    skipWatch = null;
    ownDeviceId = null;
    sdk?.disconnect();
    sdk = null;
  };

  const settleReady = () => {
    const waiters = readyWaiters;
    readyWaiters = [];
    waiters.forEach((waiter) => waiter());
  };

  /** Wait, bounded, for the SDK to hand back a device id. */
  const waitForDevice = (timeoutMs: number, signal: AbortSignal): Promise<void> => {
    if (ownDeviceId) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        window.clearTimeout(timer);
        readyWaiters = readyWaiters.filter((waiter) => waiter !== done);
        signal.removeEventListener("abort", abort);
      };
      const done = () => {
        cleanup();
        resolve();
      };
      const abort = () => {
        cleanup();
        reject(signal.reason ?? new Error("Playback command was interrupted."));
      };
      const timer = window.setTimeout(done, timeoutMs);
      readyWaiters.push(done);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
  };

  const startPlayer = async (): Promise<void> => {
    if (disposed) return;
    if (sdk) return;
    if (starting) return starting;
    const mine = ++generation;
    update({ connection: "connecting", message: undefined });
    starting = (async () => {
      try {
        const handle = await startSdkPlayer({
          getToken: () => options.tokens.get(),
          onReady: (readyDeviceId) => {
            if (disposed) return;
            invalidateCommandDeviceCache();
            ownDeviceId = readyDeviceId;
            update({ connection: "ready", message: undefined });
            startTicker();
            startPolling();
            settleReady();
            void refresh();
          },
          onNotReady: () => {
            if (disposed) return;
            invalidateCommandDeviceCache();
            ownDeviceId = null;
            skipWatch = null;
            update({
              connection: "connecting",
              activeDevice: null,
              message: "Cassette's player is reconnecting to Spotify.",
            });
          },
          onState: (state) => {
            if (disposed) return;
            if (state && state.paused && skipWatch && Date.now() <= skipWatch.until) {
              const advanced = trackOf(state)?.id !== snapshot.track?.id;
              skipWatch = null;
              if (advanced && ownDeviceId) void resumePlaybackAfterSkip(ownDeviceId);
            }
            update(mapSdkState(state));
          },
          onError: (kind, detail) => {
            if (disposed) return;
            invalidateCommandDeviceCache();
            update({ connection: "error", message: messageFor(kind, detail) });
          },
        });
        // The handle can arrive after a teardown, or after a newer start took over.
        // Holding it would leave a second Cassette registered at Spotify that nothing
        // in the app can reach, so it is disconnected here instead.
        if (disposed || mine !== generation) {
          handle.disconnect();
          return;
        }
        sdk = handle;
      } catch (error) {
        if (disposed || mine !== generation) return;
        update({
          connection: "error",
          message: error instanceof Error ? error.message : "Cassette's player could not start.",
        });
      }
    })();
    try {
      await starting;
    } finally {
      starting = null;
    }
  };

  /** Resume after a skip using Spotify's current active device ID. */
  const resumePlaybackAfterSkip = async (deviceId: string) => {
    try {
      await enqueue(async (signal, epoch) => {
        assertCommandActive(signal, epoch);
        if (ownDeviceId !== deviceId) return;
        const targetDeviceId = await resolveCommandDevice(signal, epoch);
        await options.api.put(
          `/me/player/play${query({ device_id: targetDeviceId })}`,
          undefined,
          signal,
        );
      });
    } catch {
      // A resume that fails is not worth an error of its own; the next event settles it.
    }
  };

  /** Transfer playback to a specific target while preserving the requested play state. */
  const transfer = async (deviceId: string, play: boolean, signal: AbortSignal) => {
    invalidateCommandDeviceCache();
    await options.api.put("/me/player", { device_ids: [deviceId], play }, signal);
  };

  const assertCommandActive = (signal: AbortSignal, epoch: number): void => {
    if (signal.aborted || disposed || epoch !== commandEpoch) {
      throw new Error("Playback command was interrupted because the player disconnected.");
    }
  };

  const requireOwnDeviceId = async (signal: AbortSignal, epoch: number): Promise<string> => {
    if (!ownDeviceId) {
      await waitForDevice(timings.readyTimeoutMs, signal);
      assertCommandActive(signal, epoch);
    }
    if (!ownDeviceId) throw new Error(NO_DEVICE_YET);
    return ownDeviceId;
  };

  /** Prefer Spotify's reported active ID; use the SDK ID only when none is active. */
  const resolveCommandDevice = async (
    signal: AbortSignal,
    epoch: number,
    forceRefresh = false,
  ): Promise<string> => {
    if (forceRefresh) invalidateCommandDeviceCache();
    if (commandDeviceCache) {
      if (Date.now() < commandDeviceCache.expiresAt) return commandDeviceCache.deviceId;
      invalidateCommandDeviceCache();
    }

    let playback = await currentPlayback(signal);
    assertCommandActive(signal, epoch);
    observeCommandDevice(playback);
    applyPlaybackSnapshot(playback);
    let activeId = activeDeviceId(playback);
    if (activeId) {
      cacheCommandDevice(activeId, activeId);
      return activeId;
    }
    if (playback?.device) {
      invalidateCommandDeviceCache();
      throw new Error("Spotify reports an active device but did not provide its device ID.");
    }

    const sdkWasReady = ownDeviceId !== null;
    const ownId = await requireOwnDeviceId(signal, epoch);
    // If the first read happened before the SDK became ready, get one fresh API
    // observation before falling back to its ID. Another Spotify device may have
    // become active while we waited for the SDK callback.
    if (!sdkWasReady) {
      playback = await currentPlayback(signal);
      assertCommandActive(signal, epoch);
      observeCommandDevice(playback);
      applyPlaybackSnapshot(playback);
      activeId = activeDeviceId(playback);
      if (activeId) {
        cacheCommandDevice(activeId, activeId);
        return activeId;
      }
      if (playback?.device) {
        invalidateCommandDeviceCache();
        throw new Error("Spotify reports an active device but did not provide its device ID.");
      }
    }

    cacheCommandDevice(ownId, null);
    return ownId;
  };

  /** Wait until a transfer is reflected by Spotify, not just accepted by its API. */
  const waitForCassetteActive = async (
    ownId: string,
    signal: AbortSignal,
    epoch: number,
  ): Promise<string> => {
    const deadline = Date.now() + timings.readyTimeoutMs;
    while (true) {
      assertCommandActive(signal, epoch);
      const playback = await currentPlayback(signal);
      assertCommandActive(signal, epoch);
      observeCommandDevice(playback);
      applyPlaybackSnapshot(playback);
      const id = activeDeviceId(playback);
      if (id && (id === ownId || isCassetteDevice(playback?.device?.name))) return id;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(HANDOVER_FAILED);
      await sleep(Math.min(Math.max(timings.transferDelayMs, 1_000), remaining), signal);
    }
  };

  /**
   * One FIFO coordinator for every transport request. The pending flag covers queued
   * and active work. Each active command gets a deadline and an AbortSignal that is
   * passed down to fetch, so a timeout releases the queue without leaving a request
   * running concurrently with the next command.
   */
  const enqueue = <T>(work: (signal: AbortSignal, epoch: number) => Promise<T>): Promise<T> => {
    const epoch = commandEpoch;
    pendingCommands += 1;
    update({ pending: true });

    const run = queue.then(async () => {
      if (disposed || epoch !== commandEpoch) {
        throw new Error("Playback command was interrupted because the player disconnected.");
      }
      const controller = new AbortController();
      activeCommand = controller;
      let timedOut = false;
      const timeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timings.commandTimeoutMs);
      try {
        return await work(controller.signal, epoch);
      } catch (error) {
        if (timedOut) {
          throw new Error(
            "Spotify did not confirm the playback command before it timed out. Check the connection and active device, then try again.",
          );
        }
        if (controller.signal.aborted || disposed || epoch !== commandEpoch) {
          throw new Error("Playback command was interrupted because the player disconnected.");
        }
        throw error;
      } finally {
        window.clearTimeout(timeout);
        if (activeCommand === controller) activeCommand = null;
      }
    });

    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run.finally(() => {
      if (!disposed && epoch === commandEpoch) {
        pendingCommands = Math.max(0, pendingCommands - 1);
        update({ pending: pendingCommands > 0 });
      }
    });
  };

  /**
   * Run a player command against Spotify's reported active device. Only when no
   * active device is reported does the SDK's own ID serve as the target.
   */
  const runOnDevice = (
    run: (deviceId: string, signal: AbortSignal) => Promise<void>,
    opts: { keepPlaying?: boolean } = {},
  ): Promise<void> =>
    enqueue(async (signal, epoch) => {
      let targetDeviceId = await resolveCommandDevice(signal, epoch);
      const keepPlaying = opts.keepPlaying === true && snapshot.playing;
      for (let attempt = 0; ; attempt += 1) {
        assertCommandActive(signal, epoch);
        try {
          await run(targetDeviceId, signal);
          assertCommandActive(signal, epoch);
          if (keepPlaying) skipWatch = { until: Date.now() + timings.skipWatchMs };
          return;
        } catch (error) {
          assertCommandActive(signal, epoch);
          const deviceTrouble = error instanceof SpotifyApiError && error.kind === "device";
          if (!deviceTrouble) throw error;

          const refreshedTarget = await resolveCommandDevice(signal, epoch, true);
          if (refreshedTarget !== targetDeviceId) {
            targetDeviceId = refreshedTarget;
            continue;
          }
          if (attempt >= timings.transferTries) throw new Error(HANDOVER_FAILED);
          await transfer(targetDeviceId, keepPlaying, signal);
          await sleep(timings.transferDelayMs * (attempt + 1), signal);
          targetDeviceId = await resolveCommandDevice(signal, epoch);
        }
      }
    });

  const engine: PlaybackEngine = {
    async start() {
      await startPlayer();
    },

    async stop() {
      stopPlayer();
      await starting?.catch(() => undefined);
      snapshot = { ...emptySnapshot, connection: "signed-out" };
      emit();
    },

    async getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot);
      return () => {
        listeners.delete(listener);
      };
    },

    play: () =>
      runOnDevice(async (deviceId, signal) => {
        await sdk?.activate().catch(() => undefined);
        await options.api.put(`/me/player/play${query({ device_id: deviceId })}`, undefined, signal);
      }),

    playHere: () =>
      enqueue(async (signal, epoch) => {
        const ownId = await requireOwnDeviceId(signal, epoch);
        await sdk?.activate().catch(() => undefined);
        const playback = await currentPlayback(signal);
        assertCommandActive(signal, epoch);
        observeCommandDevice(playback);
        applyPlaybackSnapshot(playback);
        const activeId = activeDeviceId(playback);
        const cassetteIsActive =
          activeId !== null &&
          (activeId === ownId || isCassetteDevice(playback?.device?.name));

        if (cassetteIsActive && activeId) {
          await options.api.put(`/me/player/play${query({ device_id: activeId })}`, undefined, signal);
          return;
        }
        if (playback?.device) {
          await transfer(ownId, true, signal);
          await waitForCassetteActive(ownId, signal, epoch);
          return;
        }

        try {
          await options.api.put(`/me/player/play${query({ device_id: ownId })}`, undefined, signal);
        } catch (error) {
          if (!(error instanceof SpotifyApiError && error.kind === "device")) throw error;
          await transfer(ownId, true, signal);
          await waitForCassetteActive(ownId, signal, epoch);
        }
      }),

    pause: () =>
      runOnDevice(async (deviceId, signal) => {
        await options.api.put(`/me/player/pause${query({ device_id: deviceId })}`, undefined, signal);
      }),

    next: () =>
      runOnDevice(
        async (deviceId, signal) => {
          await options.api.post(`/me/player/next${query({ device_id: deviceId })}`, undefined, signal);
        },
        { keepPlaying: true },
      ),

    previous: () =>
      runOnDevice(
        async (deviceId, signal) => {
          await options.api.post(`/me/player/previous${query({ device_id: deviceId })}`, undefined, signal);
        },
        { keepPlaying: true },
      ),

    seek: (positionMs) =>
      runOnDevice(async (deviceId, signal) => {
        await options.api.put(
          `/me/player/seek${query({ device_id: deviceId, position_ms: Math.max(0, Math.round(positionMs)) })}`,
          undefined,
          signal,
        );
      }),

    setVolume: (volume) =>
      runOnDevice(async (deviceId, signal) => {
        const percent = Math.max(0, Math.min(100, Math.round(volume * 100)));
        await options.api.put(
          `/me/player/volume${query({ device_id: deviceId, volume_percent: percent })}`,
          undefined,
          signal,
        );
        update({ volume: percent / 100 });
      }),

    playTracks: (uris, startUri) =>
      runOnDevice(async (deviceId, signal) => {
        const ordered = orderFrom(uris, startUri);
        await sdk?.activate().catch(() => undefined);
        await options.api.put(
          `/me/player/play${query({ device_id: deviceId })}`,
          { uris: ordered },
          signal,
        );
      }),

    playContext: (uri) =>
      runOnDevice(async (deviceId, signal) => {
        await sdk?.activate().catch(() => undefined);
        await options.api.put(
          `/me/player/play${query({ device_id: deviceId })}`,
          { context_uri: uri },
          signal,
        );
      }),

    enqueue: (uri) =>
      runOnDevice(async (deviceId, signal) => {
        await options.api.post(
          `/me/player/queue${query({ device_id: deviceId, uri })}`,
          undefined,
          signal,
        );
      }),

    setShuffle: (on) =>
      runOnDevice(async (deviceId, signal) => {
        await options.api.put(
          `/me/player/shuffle${query({ device_id: deviceId, state: on ? "true" : "false" })}`,
          undefined,
          signal,
        );
        update({ shuffle: on });
      }),

    setRepeat: (mode) =>
      runOnDevice(async (deviceId, signal) => {
        const state = apiRepeat(mode);
        await options.api.put(
          `/me/player/repeat${query({ device_id: deviceId, state })}`,
          undefined,
          signal,
        );
        update({ repeat: mode });
      }),
  };

  return {
    engine,
    /** Restore a saved Spotify session and start the playback engine. */
    async restore() {
      update({ connection: "connecting", message: undefined });
      const restored = await options.tokens.restore().catch((error: unknown) => {
        update({
          connection: "error",
          message:
            error instanceof Error
              ? error.message
              : "Cassette could not reach Spotify. Check your connection.",
        });
        return false;
      });
      if (!restored) {
        update({ connection: "signed-out", activeDevice: null, message: undefined });
        return false;
      }
      if (disposed) return false;
      await engine.start();
      return !disposed;
    },
    /** Called after Spotify authorization succeeds. */
    async afterAuthorization() {
      if (!disposed) await engine.start();
    },
    async refreshNow() {
      await refresh();
    },
    async dispose() {
      disposed = true;
      await engine.stop();
      listeners.clear();
    },
  };
}

export type SpotifyEngineRuntime = ReturnType<typeof createSpotifyEngine>;
