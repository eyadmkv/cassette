/**
 * The Spotify playback provider.
 *
 * Design rules this file exists to enforce:
 *  - Player commands follow Spotify's currently active device ID when one exists.
 *    The SDK's own ID is only a fallback when Spotify reports no active device.
 *  - Any active device named Cassette is treated as Cassette for the UI, even if
 *    Spotify has re-registered it with an ID different from the SDK's last ID.
 *  - Nothing reports playing when nothing is playing.
 *  - Every command goes through the coordinator in ../command-coordinator.ts.
 *  - An explicit "Play here instead" transfers playback to Cassette's SDK device.
 */
import type {
  PlaybackEngine,
  PlaybackSnapshot,
  Repeat,

  Track,
} from "../playback";
import { emptySnapshot, fillTrackFields } from "../playback";

import { isTrackUri } from "../deck-view";
import { query, SpotifyApiError, type Api } from "./api";
import {
  createCoordinator,
  INTERRUPTED,
  LOST,
  specFor,
  SETTLE_MS,
} from "../command-coordinator";
import { spotifyContentUrl, toTrack } from "./types";
import { startSdkPlayer, type PlayerErrorKind, type SdkHandle, type SdkState } from "./player";
import type { TokenSource } from "./auth";
import { windowIsHidden } from "../window-visibility";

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
  /** How long after the last command before the real state is read back. */
  settleMs: number;
};


export const DEFAULT_TIMINGS: ProviderTimings = {
  readyTimeoutMs: 8_000,
  transferTries: 2,
  transferDelayMs: 400,
  skipWatchMs: 2_500,
  commandTimeoutMs: 15_000,
  settleMs: SETTLE_MS,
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
  item?: unknown;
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
  // The documented SDK track object is thin: no isrc, no disc number, no popularity and no
  // web URL. Those are read here anyway, in both the web API's shape and the flat app shape,
  // because dropping them when a payload does carry them is silent and expensive: the lyrics
  // lookup compares isrc and falls back to title and artist alone without one, so two
  // pressings of the same song become indistinguishable. Values are held to the same rules
  // `toTrack` applies to a web API payload. `fillTrackFields` then completes whatever the
  // player still left out from a fuller description of the same track.
  const isrc = current.external_ids?.isrc ?? current.isrc;
  const discNumber = current.disc_number ?? current.discNumber;
  const popularity = current.popularity;
  return {
    id: current.uri,
    title: current.name,
    artist: (current.artists ?? []).map((a) => a.name).filter(Boolean).join(", ") || "Unknown artist",
    primaryArtist: current.artists?.[0]?.name,
    album: current.album?.name ?? "",
    albumId: current.album?.uri,
    discNumber:
      typeof discNumber === "number" && Number.isInteger(discNumber) && discNumber >= 1
        ? discNumber
        : undefined,
    artworkUrl: artwork,
    spotifyUrl: spotifyContentUrl(current.external_urls?.spotify ?? current.spotifyUrl),
    // The SDK's own track object carries no duration; the state does, and it is the same
    // measurement. Without this the track went to the lyrics walk at zero seconds, which reads
    // as a duration nobody can match and costs a timed sheet its timing.
    durationMs: current.duration_ms ?? state?.duration ?? 0,
    isrc: typeof isrc === "string" && isrc.trim() ? isrc.trim() : undefined,
    popularity:
      typeof popularity === "number" && Number.isFinite(popularity) ? popularity : undefined,
  };
};


/**
 * The clock a snapshot is published with: where the position was, and how fast it moves.
 *
 * The snapshot's `positionMs` is a sample, not a live value. A reader that needs the position
 * between reports, which is what the sung line on the label does sixty times a second, works
 * it out from this anchor. Publish a position without an anchor and that reader stands still
 * while the progress bar, which only reads the sample, keeps moving.
 */
export function anchorFor(
  positionMs: number,
  playing: boolean,
  atMs: number,
): NonNullable<PlaybackSnapshot["positionAnchor"]> {
  return { positionMs, atMs, speed: playing ? 1 : 0 };
}

/**
 * Where the deck's clock goes on the next tick, or null when it should not move.
 *
 * While the window is hidden nothing ticks: the position is not being drawn, so advancing it
 * every second only re-renders a window nobody can see. The snapshot's anchor carries the time
 * the window was away, so the first tick after it comes back lands where the song actually is
 * rather than one second on from where it stopped.
 */
export function tickPosition(
  snapshot: Pick<PlaybackSnapshot, "playing" | "positionMs" | "durationMs" | "positionAnchor">,
  hidden: boolean,
  now: number,
): number | null {
  if (hidden || !snapshot.playing || !snapshot.durationMs) return null;
  const anchor = snapshot.positionAnchor;
  // With an anchor the tick lands on the real position; without one it steps a second on, which
  // is what the counter did before there was an anchor to read.
  const anchored = anchor
    ? anchor.positionMs + Math.max(0, now - anchor.atMs) * anchor.speed
    : snapshot.positionMs + 1000;
  const next = Math.min(Math.round(Math.max(snapshot.positionMs, anchored)), snapshot.durationMs);
  return next === snapshot.positionMs ? null : next;
}

const clampedVolume = (value: number | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;

/**
 * Pure mapping from an SDK state to the interface's snapshot fields.
 *
 * Volume is part of the mapping, not an afterthought: the caller passes the
 * player's own reading (read once per start via `getVolume()`, which an SDK
 * state event cannot supply) and it wins over a volume the payload itself
 * carried. When neither is known the field is left out entirely, so applying
 * the patch keeps the snapshot's current volume instead of resetting it —
 * resetting to a default here is what opened the knob at 100% until the
 * fifteen-second poll caught up.
 */
export function mapSdkState(state: SdkState | null, volume?: number): Partial<PlaybackSnapshot> {
  if (!state) return { playing: false };
  const mappedVolume = clampedVolume(volume) ?? clampedVolume(state.volume);
  return {
    playing: !state.paused,
    track: trackOf(state),
    positionMs: state.position ?? 0,
    durationMs: state.duration ?? 0,
    repeat: REPEATS[state.repeat_mode ?? 0] ?? "off",
    shuffle: Boolean(state.shuffle),
    ...(mappedVolume !== undefined ? { volume: mappedVolume } : {}),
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
  // A player that has not been started is signed out, not connecting. Showing
  // "connecting" from construction is what left the interface spinning before
  // anybody had asked Spotify for anything.
  let snapshot: PlaybackSnapshot = { ...emptySnapshot, connection: "signed-out" };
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
  /** Set while a skip we issued may still be reported back as paused. */
  let skipWatch: { until: number } | null = null;
  /** The last track the web API described, which is the only description that carries an isrc. */
  let apiTrack: Track | null = null;
  /**
   * A volume read asked for before the SDK handle existed. On a first start the
   * ready event fires before `startSdkPlayer` returns its handle, so the read
   * from `onReady` finds no player; this remembers it until the handle lands.
   */
  let volumeReadPending = false;

  const emit = () => {
    const current = snapshot;
    listeners.forEach((listener) => listener(current));
  };


  const update = (patch: Partial<PlaybackSnapshot>) => {
    const next = { ...snapshot, ...patch };
    // Every patch that moves the position, or changes whether it is moving, re-anchors the
    // clock. Without this the snapshot says where playback is but not since when, and a
    // reader that runs its own clock has nothing to advance from.
    if (patch.positionMs !== undefined || patch.playing !== undefined) {
      next.positionAnchor = anchorFor(next.positionMs, next.playing, Date.now());
    }
    snapshot = next;
    emit();
  };

  /**
   * Publish an SDK report, completed with what only the web API knows.
   *
   * Every SDK report goes through here rather than through `mapSdkState` directly, because the
   * player describes the same track over and over with none of its extra fields: an isrc added
   * by a poll would otherwise be dropped by the next event, and by the reconcile after every
   * command burst.
   */
  const applySdkState = (state: SdkState | null) => {
    const mapped = mapSdkState(state);
    // Completed from both fuller descriptions of the same track: the last one
    // the web API gave, and the track already on the snapshot. The second is
    // not redundant — a poll whose item describes the track more thinly
    // replaces `apiTrack`, and only the snapshot still holds the isrc it
    // dropped. Either way, a thin player report never strips fields that are
    // already known, which is how a restored tape used to lose them.
    const completed = fillTrackFields(fillTrackFields(mapped.track ?? null, apiTrack), snapshot.track);
    update(completed ? { ...mapped, track: completed } : mapped);
  };

  /**
   * Ask the player for its own volume.
   *
   * The SDK state has no volume field, so without this the snapshot keeps the volume it was
   * born with until the first poll answers, which is a knob that does not match the sound
   * coming out of the speakers for the first few seconds after a launch or a reconnect.
   * It is read once per start rather than on every state event, so it cannot fight the
   * optimistic value `setVolume` publishes. A read asked for before the handle exists, or
   * one the player refuses, stays pending for the next trigger instead of being dropped.
   */
  const readSdkVolume = async () => {
    if (disposed) return;
    const player = sdk;
    if (!player) {
      volumeReadPending = true;
      return;
    }
    try {
      const value = await player.getVolume();
      // A handle replaced or torn down while the read was in flight must not
      // publish its volume over the new player's.
      if (disposed || sdk !== player) return;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        volumeReadPending = true;
        return;
      }
      volumeReadPending = false;
      update({ volume: Math.min(1, Math.max(0, value)) });
    } catch {
      // A player that will not report its volume leaves the last known value in place.
      if (!disposed && sdk === player) volumeReadPending = true;
    }
  };

  const invalidateCommandDeviceCache = () => {
    commandDeviceCache = null;
  };

  /** Failures after which the presses waiting in line must not be sent. */
  const isFatal = (error: unknown): boolean => {
    if (error instanceof SpotifyApiError) {
      return ["auth", "premium", "device", "rate-limit", "network"].includes(error.kind);
    }
    return error instanceof Error && [HANDOVER_FAILED, NO_DEVICE_YET].includes(error.message);
  };


  const coordinator = createCoordinator({
    timeoutMs: timings.commandTimeoutMs,
    settleMs: timings.settleMs,
    onBusy: (pending) => update({ pending }),
    isFatal,
    // A request that never answered says nothing good about its target.
    onTimeout: invalidateCommandDeviceCache,
    reconcile: (current, failed) => reconcile(current, failed),
  });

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
      const next = tickPosition(snapshot, windowIsHidden(), Date.now());
      if (next !== null) update({ positionMs: next });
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
    // Only the web API describes a track fully; the player never does. Keeping the last
    // description completes a track the player reports without waiting for another poll.
    const detailed = toTrack(playback.item);
    if (detailed) apiTrack = detailed;
    const enriched = fillTrackFields(snapshot.track, detailed);
    if (isLocal) {
      update({
        activeDevice,
        playing: Boolean(playback?.is_playing),
        ...(enriched && enriched !== snapshot.track ? { track: enriched } : {}),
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

    // The SDK says nothing about another device, so this read carries the track too.
    const track = detailed;
    const repeat = playback.repeat_state;
    update({
      activeDevice,
      playing: Boolean(playback?.is_playing),
      positionMs: playback?.progress_ms ?? 0,
      shuffle: Boolean(playback?.shuffle_state),
      ...(track ? { track, durationMs: track.durationMs } : {}),
      ...(repeat ? { repeat: repeat === "context" ? "all" : repeat === "track" ? "one" : "off" } : {}),
      ...(typeof playback.device?.volume_percent === "number"
        ? { volume: playback.device.volume_percent / 100 }
        : {}),
    });

  };

  /** Read Spotify's current active device; the SDK ID is not authoritative here. */
  const refresh = async () => {
    if (disposed) return;
    const at = coordinator.revision();
    // A read that overlaps a command may describe the state before it.
    const stale = () => disposed || coordinator.busy() || at !== coordinator.revision();
    try {
      const playback = await currentPlayback();
      if (stale()) return;
      observeCommandDevice(playback);
      applyPlaybackSnapshot(playback);
    } catch (error) {
      if (stale()) return;
      if (error instanceof SpotifyApiError && error.kind === "auth") {

        update({ connection: "error", message: error.message, activeDevice: null });
      } else {
        // Do not leave a stale external-device banner visible when the API read failed.
        update({ activeDevice: null });
      }
    }
  };

  /** After a burst of commands, show what is true instead of what was asked for. */
  const reconcile = async (current: () => boolean, failed: boolean) => {
    if (disposed || !current()) return;
    // After a failure the target and volume are in doubt too, which only the API knows.
    if (!failed && sdk && (snapshot.activeDevice === null || snapshot.activeDevice.isLocal)) {
      // The SDK answers locally and spends none of the rate limit.
      const state = await sdk.currentState().catch(() => null);
      if (disposed || !current()) return;

      if (state) {
        applySdkState(state);
        return;
      }
    }
    if (options.api.limitedForMs() > 0) return;
    await refresh();
  };

  const startPolling = () => {
    if (poller !== undefined) return;
    poller = window.setInterval(() => {
      // A rate limit is the one thing a poll must not spend. The next tick after the
      // cooldown is the one that asks.
      if (options.api.limitedForMs() > 0 || coordinator.busy()) return;
      void refresh();

    }, pollMs);
  };

  const stopPlayer = () => {
    // Invalidate any start that is still in flight: its handle is disconnected when
    // it arrives instead of being left registered at Spotify with nobody holding it.
    generation += 1;
    invalidateCommandDeviceCache();
    coordinator.reset();
    settleReady();
    stopTicker();
    stopPoller();
    skipWatch = null;
    ownDeviceId = null;
    volumeReadPending = false;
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
            void readSdkVolume();
            void refresh();
          },
          onNotReady: () => {
            if (disposed) return;
            invalidateCommandDeviceCache();
            ownDeviceId = null;
            skipWatch = null;
            // The running command may still recover before its deadline by waiting
            // for the replacement device. Presses waiting behind it are dropped.
            coordinator.drop(new Error(LOST));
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
              // A play or pause the listener asked for outranks this repair.
              if (advanced && ownDeviceId && !coordinator.has("transport")) {
                void resumePlaybackAfterSkip(ownDeviceId);
              }
            }
            applySdkState(state);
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
        // The ready event fires before the handle exists on a first start, so the volume read
        // it asked for is pending; this is where it lands. In the other ordering ready has
        // yet to fire, and its handler makes the same request once the handle exists.
        if (volumeReadPending) void readSdkVolume();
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
      await coordinator.submit({ slot: "transport" }, async (signal) => {
        assertCommandActive(signal);

        if (ownDeviceId !== deviceId) return;
        const targetDeviceId = await resolveCommandDevice(signal);
        await options.api.put(
          `/me/player/play${query({ device_id: targetDeviceId })}`,
          undefined,
          signal,
        );
      });
    } catch {
      // A resume that fails is not worth an error of its own; reconciliation settles it.
    }
  };

  /** Transfer playback to a specific target while preserving the requested play state. */
  const transfer = async (deviceId: string, play: boolean, signal: AbortSignal) => {
    invalidateCommandDeviceCache();

    await options.api.put("/me/player", { device_ids: [deviceId], play }, signal);
  };

  const assertCommandActive = (signal: AbortSignal): void => {
    if (signal.aborted || disposed) throw new Error(INTERRUPTED);
  };

  const requireOwnDeviceId = async (signal: AbortSignal): Promise<string> => {
    if (!ownDeviceId) {
      await waitForDevice(timings.readyTimeoutMs, signal);
      assertCommandActive(signal);
    }
    if (!ownDeviceId) throw new Error(NO_DEVICE_YET);
    return ownDeviceId;
  };


  /** Prefer Spotify's reported active ID; use the SDK ID only when none is active. */
  const resolveCommandDevice = async (
    signal: AbortSignal,
    forceRefresh = false,
  ): Promise<string> => {
    if (forceRefresh) invalidateCommandDeviceCache();
    if (commandDeviceCache) {
      if (Date.now() < commandDeviceCache.expiresAt) return commandDeviceCache.deviceId;
      invalidateCommandDeviceCache();
    }

    let playback = await currentPlayback(signal);
    assertCommandActive(signal);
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
    const ownId = await requireOwnDeviceId(signal);
    // If the first read happened before the SDK became ready, get one fresh API
    // observation before falling back to its ID. Another Spotify device may have
    // become active while we waited for the SDK callback.
    if (!sdkWasReady) {
      playback = await currentPlayback(signal);

      assertCommandActive(signal);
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
  ): Promise<string> => {
    const deadline = Date.now() + timings.readyTimeoutMs;
    while (true) {
      assertCommandActive(signal);
      const playback = await currentPlayback(signal);
      assertCommandActive(signal);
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
   * Run a player command against Spotify's reported active device. Only when no
   * active device is reported does the SDK's own ID serve as the target.
   */
  const runOnDevice = (
    spec: ReturnType<typeof specFor>,
    run: (deviceId: string, signal: AbortSignal) => Promise<void>,
    opts: { keepPlaying?: boolean } = {},
  ): Promise<void> =>
    coordinator.submit(spec, async (signal) => {

      let targetDeviceId = await resolveCommandDevice(signal);
      const keepPlaying = opts.keepPlaying === true && snapshot.playing;
      for (let attempt = 0; ; attempt += 1) {
        assertCommandActive(signal);
        try {
          await run(targetDeviceId, signal);
          assertCommandActive(signal);
          if (keepPlaying) skipWatch = { until: Date.now() + timings.skipWatchMs };
          return;
        } catch (error) {
          assertCommandActive(signal);
          const deviceTrouble = error instanceof SpotifyApiError && error.kind === "device";
          if (!deviceTrouble) throw error;

          const refreshedTarget = await resolveCommandDevice(signal, true);
          if (refreshedTarget !== targetDeviceId) {

            targetDeviceId = refreshedTarget;
            continue;
          }
          if (attempt >= timings.transferTries) throw new Error(HANDOVER_FAILED);
          await transfer(targetDeviceId, keepPlaying, signal);
          await sleep(timings.transferDelayMs * (attempt + 1), signal);
          targetDeviceId = await resolveCommandDevice(signal);
        }
      }
    });

  /**
   * Make Cassette's own device the active one, and answer with the id to
   * command.
   *
   * Playback used to follow whatever device Spotify had active, so pressing
   * play in Cassette could start the track somewhere else entirely. Cassette is
   * a client, not a remote: taking the device is what makes play mean play here.
   */
  const ensureCassetteActive = async (signal: AbortSignal): Promise<string> => {
    const ownId = await requireOwnDeviceId(signal);
    await sdk?.activate().catch(() => undefined);
    const playback = await currentPlayback(signal);
    assertCommandActive(signal);
    observeCommandDevice(playback);
    applyPlaybackSnapshot(playback);
    const activeId = activeDeviceId(playback);
    const cassetteIsActive =
      activeId !== null && (activeId === ownId || isCassetteDevice(playback?.device?.name));
    if (cassetteIsActive && activeId) return activeId;
    // The claim runs whether or not Spotify names another device. It used to run only
    // when one was named, so the state that needs it most - a session that has just
    // reconnected, where Spotify reports no device at all - skipped it, and the play
    // that followed went to a device Spotify did not consider active and came back
    // 404 "no active device". The notice for that tells the listener to press Play
    // again, and every press took the same path and failed the same way.
    const takenFrom = Boolean(playback?.device);
    await transfer(ownId, true, signal);
    // A device that was taken over is read back, because Spotify can answer the
    // transfer and still be playing on the old one. With no device named there is
    // nothing to take over and no old device to keep playing: the claim is the whole
    // act, and waiting for the listing to catch up only spends the command's deadline.
    if (takenFrom) await waitForCassetteActive(ownId, signal);
    return ownId;
  };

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
      coordinator.submit(specFor("play"), async (signal) => {
        const deviceId = await ensureCassetteActive(signal);
        try {
          await options.api.put(`/me/player/play${query({ device_id: deviceId })}`, undefined, signal);
        } catch (error) {
          if (!(error instanceof SpotifyApiError && error.kind === "device")) throw error;
          const ownId = await requireOwnDeviceId(signal);
          await transfer(ownId, true, signal);
          await waitForCassetteActive(ownId, signal);
          await options.api.put(`/me/player/play${query({ device_id: ownId })}`, undefined, signal);
        }
      }),

    playHere: () =>
      coordinator.submit(specFor("playHere"), async (signal) => {
        const deviceId = await ensureCassetteActive(signal);
        try {
          await options.api.put(`/me/player/play${query({ device_id: deviceId })}`, undefined, signal);
        } catch (error) {
          if (!(error instanceof SpotifyApiError && error.kind === "device")) throw error;
          const ownId = await requireOwnDeviceId(signal);
          await transfer(ownId, true, signal);
          await waitForCassetteActive(ownId, signal);
          await options.api.put(`/me/player/play${query({ device_id: ownId })}`, undefined, signal);
        }
      }),

    pause: () =>
      runOnDevice(specFor("pause"), async (deviceId, signal) => {
        // A pause after a skip is the listener's, not one for the skip repair to undo.
        skipWatch = null;
        await options.api.put(`/me/player/pause${query({ device_id: deviceId })}`, undefined, signal);
      }),


    next: () =>
      runOnDevice(
        specFor("next"),
        async (deviceId, signal) => {
          await options.api.post(`/me/player/next${query({ device_id: deviceId })}`, undefined, signal);
        },
        { keepPlaying: true },
      ),

    previous: () =>
      runOnDevice(
        specFor("previous"),
        async (deviceId, signal) => {
          await options.api.post(`/me/player/previous${query({ device_id: deviceId })}`, undefined, signal);
        },
        { keepPlaying: true },

      ),

    seek: (positionMs) =>
      runOnDevice(specFor("seek", positionMs), async (deviceId, signal) => {
        await options.api.put(
          `/me/player/seek${query({ device_id: deviceId, position_ms: Math.max(0, Math.round(positionMs)) })}`,
          undefined,
          signal,
        );
      }),

    setVolume: (volume) =>
      runOnDevice(specFor("setVolume", volume), async (deviceId, signal) => {
        const percent = Math.max(0, Math.min(100, Math.round(volume * 100)));
        await options.api.put(
          `/me/player/volume${query({ device_id: deviceId, volume_percent: percent })}`,

          undefined,
          signal,
        );
        update({ volume: percent / 100 });
      }),

    playTracks: (uris, startUri) =>
      coordinator.submit(specFor("playTracks", uris, startUri), async (signal) => {
        const ordered = orderFrom(uris, startUri);
        const deviceId = await ensureCassetteActive(signal);
        await options.api.put(
          `/me/player/play${query({ device_id: deviceId })}`,
          { uris: ordered },
          signal,
        );
      }),


    playContext: (uri) =>
      coordinator.submit(specFor("playContext", uri), async (signal) => {
        const deviceId = await ensureCassetteActive(signal);
        // A track is not a context. Spotify answers a track handed over as context_uri with
        // 400 "Non supported context uri", so a track goes in uris even when a caller reached
        // this method with one; anything else is the context it says it is.
        const body = isTrackUri(uri) ? { uris: [uri] } : { context_uri: uri };
        await options.api.put(
          `/me/player/play${query({ device_id: deviceId })}`,
          body,
          signal,
        );
      }),

    enqueue: (uri) =>
      runOnDevice(specFor("enqueue", uri), async (deviceId, signal) => {
        await options.api.post(
          `/me/player/queue${query({ device_id: deviceId, uri })}`,
          undefined,

          signal,
        );
      }),

    setShuffle: (on) =>
      runOnDevice(specFor("setShuffle", on), async (deviceId, signal) => {
        await options.api.put(
          `/me/player/shuffle${query({ device_id: deviceId, state: on ? "true" : "false" })}`,
          undefined,
          signal,
        );
        update({ shuffle: on });
      }),

    setRepeat: (mode) =>
      runOnDevice(specFor("setRepeat", mode), async (deviceId, signal) => {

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
