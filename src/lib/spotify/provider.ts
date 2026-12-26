/**
 * The Spotify playback provider.
 *
 * Design rules this file exists to enforce:
 *  - Cassette's own SDK device is the target of every command, never "whatever
 *    device Spotify happens to have active".
 *  - The SDK's state event is the source of truth for Cassette's device; polling
 *    is only for noticing other devices and for recovering a missed event.
 *  - Nothing reports playing when nothing is playing.
 */
import type {
  PlaybackProvider,
  PlaybackSnapshot,
  Repeat,
  Track,
} from "../playback";
import { emptySnapshot } from "../playback";
import { query, SpotifyApiError, type Api } from "./api";
import { startSdkPlayer, type PlayerErrorKind, type SdkHandle, type SdkState } from "./player";
import type { TokenSource } from "./auth";

const REPEATS: Repeat[] = ["off", "all", "one"];

/**
 * Spotify's API calls these states context and track; the interface calls them
 * all and one. Sending the interface names asks for a state that does not exist,
 * and repeat stays off without an error.
 */
export const apiRepeat = (mode: Repeat): "off" | "context" | "track" =>
  mode === "all" ? "context" : mode === "one" ? "track" : "off";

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
    progressMs: state.position ?? 0,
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

export type SpotifyProviderOptions = {
  tokens: TokenSource;
  api: Api;
  pollMs?: number;
};

export function createSpotifyProvider(options: SpotifyProviderOptions) {
  const pollMs = options.pollMs ?? 15_000;
  let snapshot: PlaybackSnapshot = { ...emptySnapshot, connection: "connecting" };
  const listeners = new Set<(snapshot: PlaybackSnapshot) => void>();
  let sdk: SdkHandle | null = null;
  let ticker: number | undefined;
  let poller: number | undefined;
  let disposed = false;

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
      window.clearInterval(ticker);
      ticker = undefined;
    }
  };

  /** Advance the counter between SDK events so the reels and the time do not jump. */
  const startTicker = () => {
    if (ticker !== undefined) return;
    ticker = window.setInterval(() => {
      if (!snapshot.playing || !snapshot.durationMs) return;
      const next = Math.min(snapshot.progressMs + 1000, snapshot.durationMs);
      if (next !== snapshot.progressMs) update({ progressMs: next });
    }, 1000);
  };

  const stopPoller = () => {
    if (poller !== undefined) {
      window.clearInterval(poller);
      poller = undefined;
    }
  };

  /**
   * Ask Spotify what is playing. Used to notice another device taking over and to
   * recover if an SDK event was missed; it never overrides Cassette's own device.
   */
  const refresh = async () => {
    if (disposed) return;
    try {
      const playback = (await options.api.get("/me/player")) as
        | {
            is_playing?: boolean;
            progress_ms?: number;
            device?: { id?: string; name?: string; volume_percent?: number };
            shuffle_state?: boolean;
            repeat_state?: string;
          }
        | null;
      if (disposed) return;
      const activeId = playback?.device?.id ?? null;
      const isOurs = Boolean(snapshot.deviceId) && activeId === snapshot.deviceId;
      if (isOurs) {
        update({
          externalDevice: undefined,
          volume:
            typeof playback?.device?.volume_percent === "number"
              ? playback.device.volume_percent / 100
              : snapshot.volume,
        });
        return;
      }
      if (activeId) {
        update({
          externalDevice: playback?.device?.name ?? "another device",
          playing: Boolean(playback?.is_playing),
          progressMs: playback?.progress_ms ?? 0,
          shuffle: Boolean(playback?.shuffle_state),
        });
      } else {
        update({ externalDevice: undefined, playing: false });
      }
    } catch (error) {
      if (error instanceof SpotifyApiError && error.kind === "auth") {
        update({ connection: "error", message: error.message });
      }
      // Anything else is transient; the next poll or SDK event will settle it.
    }
  };

  const startPolling = () => {
    if (poller !== undefined) return;
    poller = window.setInterval(() => {
      void refresh();
    }, pollMs);
  };

  const stopPlayer = () => {
    stopTicker();
    stopPoller();
    sdk?.disconnect();
    sdk = null;
  };

  const startPlayer = async () => {
    if (sdk) return;
    update({ connection: "connecting", message: undefined });
    try {
      sdk = await startSdkPlayer({
        getToken: () => options.tokens.get(),
        onReady: (deviceId) => {
          if (disposed) return;
          update({ connection: "ready", deviceId, message: undefined });
          startTicker();
          startPolling();
          void refresh();
        },
        onNotReady: () => {
          if (disposed) return;
          update({
            connection: "connecting",
            deviceId: null,
            message: "Cassette's player is reconnecting to Spotify.",
          });
        },
        onState: (state) => {
          if (disposed) return;
          update({ ...mapSdkState(state), externalDevice: undefined });
        },
        onError: (kind, detail) => {
          if (disposed) return;
          update({ connection: "error", message: messageFor(kind, detail) });
        },
      });
    } catch (error) {
      update({
        connection: "error",
        message: error instanceof Error ? error.message : "Cassette's player could not start.",
      });
    }
  };

  /** Move playback to Cassette's device without starting it. */
  const transfer = async (deviceId: string) => {
    await options.api.put("/me/player", { device_ids: [deviceId], play: false });
  };

  /**
   * Run a player command against Cassette's device. If Spotify says there is no
   * active device, take playback over and try once more; that is the difference
   * between "Cassette is a device" and "Cassette controls the phone".
   */
  const withDevice = async (run: (deviceId: string) => Promise<void>) => {
    const deviceId = snapshot.deviceId;
    if (!deviceId) {
      throw new Error(
        "Cassette's player is still starting. Wait a moment, then try again.",
      );
    }
    update({ pending: true });
    try {
      try {
        await run(deviceId);
      } catch (error) {
        if (error instanceof SpotifyApiError && error.kind === "device") {
          await transfer(deviceId);
          await run(deviceId);
        } else {
          throw error;
        }
      }
      update({ externalDevice: undefined });
    } finally {
      update({ pending: false });
    }
  };

  const provider: PlaybackProvider = {
    async connect() {
      await startPlayer();
    },

    async disconnect() {
      stopPlayer();
      await options.tokens.forget();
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
      withDevice(async (deviceId) => {
        await sdk?.activate().catch(() => undefined);
        await options.api.put(`/me/player/play${query({ device_id: deviceId })}`);
      }),

    pause: () =>
      withDevice(async (deviceId) => {
        await options.api.put(`/me/player/pause${query({ device_id: deviceId })}`);
      }),

    next: () =>
      withDevice(async (deviceId) => {
        await options.api.post(`/me/player/next${query({ device_id: deviceId })}`);
      }),

    previous: () =>
      withDevice(async (deviceId) => {
        await options.api.post(`/me/player/previous${query({ device_id: deviceId })}`);
      }),

    seek: (positionMs) =>
      withDevice(async (deviceId) => {
        await options.api.put(
          `/me/player/seek${query({ device_id: deviceId, position_ms: Math.max(0, Math.round(positionMs)) })}`,
        );
      }),

    setVolume: (volume) =>
      withDevice(async (deviceId) => {
        const percent = Math.max(0, Math.min(100, Math.round(volume * 100)));
        await options.api.put(`/me/player/volume${query({ device_id: deviceId, volume_percent: percent })}`);
        update({ volume: percent / 100 });
      }),

    playTracks: (uris, startUri) =>
      withDevice(async (deviceId) => {
        const ordered = orderFrom(uris, startUri);
        await sdk?.activate().catch(() => undefined);
        await options.api.put(`/me/player/play${query({ device_id: deviceId })}`, {
          uris: ordered,
        });
      }),

    playContext: (uri) =>
      withDevice(async (deviceId) => {
        await sdk?.activate().catch(() => undefined);
        await options.api.put(`/me/player/play${query({ device_id: deviceId })}`, {
          context_uri: uri,
        });
      }),

    enqueue: (uri) =>
      withDevice(async (deviceId) => {
        await options.api.post(`/me/player/queue${query({ device_id: deviceId, uri })}`);
      }),

    setShuffle: (on) =>
      withDevice(async (deviceId) => {
        await options.api.put(
          `/me/player/shuffle${query({ device_id: deviceId, state: on ? "true" : "false" })}`,
        );
        update({ shuffle: on });
      }),

    setRepeat: (mode) =>
      withDevice(async (deviceId) => {
        const state = apiRepeat(mode);
        await options.api.put(`/me/player/repeat${query({ device_id: deviceId, state })}`);
        update({ repeat: mode });
      }),
  };

  return {
    provider,
    /** Restore a saved session and bring the player up. */
    async start() {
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
        update({ connection: "signed-out", deviceId: null, message: undefined });
        return false;
      }
      await startPlayer();
      return true;
    },
    /** Called after a successful sign-in. */
    async signedIn() {
      await startPlayer();
    },
    async refreshNow() {
      await refresh();
    },
    dispose() {
      disposed = true;
      stopPlayer();
      listeners.clear();
    },
    snapshot(): PlaybackSnapshot {
      return snapshot;
    },
  };
}

export type SpotifyProvider = ReturnType<typeof createSpotifyProvider>;
