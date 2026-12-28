/**
 * The Spotify Web Playback SDK, wrapped so its lifecycle is explicit.
 *
 * The SDK is the only reason Cassette can be its own playback device, so its
 * states are kept apart from everything else: the script loading, the player
 * existing, the player being ready with a device id, and playback actually
 * working are four different things and the interface needs to tell them apart.
 */

import { INITIAL_VOLUME } from "../playback";

const SDK_SRC = "https://sdk.scdn.co/spotify-player.js";

export type SdkTrack = {
  uri?: string;
  name?: string;
  duration_ms?: number;
  artists?: { name?: string }[];
  album?: { name?: string; uri?: string; images?: { url?: string; width?: number }[] };
  /**
   * The documented SDK track carries none of these, but a payload that does —
   * a newer SDK, or one reshaped by an intermediary — must not lose them at
   * the mapping layer. `provider.ts` reads them when present and validates
   * them the same way the web API shape is validated in `types.ts`.
   */
  external_ids?: { isrc?: string };
  external_urls?: { spotify?: string };
  disc_number?: number;
  popularity?: number;
  /** The same fields in the flat shape the app's own Track type uses. */
  isrc?: string;
  spotifyUrl?: string;
  discNumber?: number;
};

export type SdkState = {
  paused: boolean;
  position: number;
  duration: number;
  repeat_mode?: number;
  shuffle?: boolean;
  track_window?: { current_track?: SdkTrack };
  /**
   * Not part of the documented state, which has no volume field at all (that
   * is what `getVolume()` is for). Declared so a payload that does carry one
   * is mapped instead of silently dropped; absent, the mapping leaves the
   * snapshot's volume alone rather than inventing one.
   */
  volume?: number;
};

type SdkPlayer = {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, listener: (payload: unknown) => void): boolean;
  removeListener?(event: string, listener?: (payload: unknown) => void): boolean;
  activateElement(): Promise<void>;
  getCurrentState(): Promise<SdkState | null>;
  setVolume?(volume: number): Promise<void>;
  getVolume?(): Promise<number>;
};

type SdkGlobal = {
  Player: new (options: {
    name: string;
    getOAuthToken: (callback: (token: string) => void) => void;
    volume?: number;
  }) => SdkPlayer;
};

declare global {
  interface Window {
    Spotify?: SdkGlobal;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let loadPromise: Promise<void> | null = null;

/** Load the SDK script once, no matter how many times this is called. */
export function loadSdk(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("No window."));
  if (window.Spotify) return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      loadPromise = null;
      reject(new Error("Spotify's player took too long to load. Check your connection."));
    }, 20_000);

    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timer);
      resolve();
    };

    const script = document.createElement("script");
    script.src = SDK_SRC;
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timer);
      loadPromise = null;
      reject(new Error("Cassette could not load Spotify's player. Check your connection."));
    };
    document.head.append(script);
  });

  return loadPromise;
}

export type PlayerErrorKind =
  | "initialization_error"
  | "authentication_error"
  | "account_error"
  | "playback_error";

export type PlayerHandlers = {
  getToken: () => Promise<string>;
  onReady: (deviceId: string) => void;
  onNotReady: () => void;
  onState: (state: SdkState | null) => void;
  onError: (kind: PlayerErrorKind, message: string) => void;
};

export type SdkHandle = {
  connect(): Promise<void>;
  disconnect(): void;
  activate(): Promise<void>;
  currentState(): Promise<SdkState | null>;
  /**
   * The player's own volume, 0-1. The SDK state carries no volume field, so this is the only
   * way to learn it without asking the web API, which costs a round trip.
   */
  getVolume(): Promise<number>;
};

/**
 * The volume the player is created with, and what it reports if it cannot be asked.
 * The same value a snapshot is born with (INITIAL_VOLUME), so the knob agrees
 * with the player from the first frame instead of opening at 100%.
 */
const DEFAULT_VOLUME = INITIAL_VOLUME;

export async function startSdkPlayer(handlers: PlayerHandlers): Promise<SdkHandle> {
  await loadSdk();
  const sdk = window.Spotify;
  if (!sdk) throw new Error("Spotify's player did not become available.");

  const player = new sdk.Player({
    name: "Cassette",
    volume: DEFAULT_VOLUME,
    getOAuthToken: (callback) => {
      handlers
        .getToken()
        .then(callback)
        .catch(() => {
          handlers.onError(
            "authentication_error",
            "Cassette could not renew its Spotify session, so the player stopped.",
          );
        });
    },
  });

  const listeners: [string, (payload: unknown) => void][] = [];
  const on = (event: string, listener: (payload: unknown) => void) => {
    player.addListener(event, listener);
    listeners.push([event, listener]);
  };

  on("ready", (payload) => {
    const detail = payload as { device_id?: string } | undefined;
    if (detail?.device_id) handlers.onReady(detail.device_id);
  });
  on("not_ready", () => handlers.onNotReady());
  on("player_state_changed", (payload) => handlers.onState((payload as SdkState) ?? null));
  for (const kind of [
    "initialization_error",
    "authentication_error",
    "account_error",
    "playback_error",
  ] as PlayerErrorKind[]) {
    on(kind, (payload) => {
      const detail = payload as { message?: string } | undefined;
      handlers.onError(kind, detail?.message ?? "Spotify's player reported an error.");
    });
  }

  const connected = await player.connect();
  if (!connected) {
    throw new Error("Spotify would not register Cassette as a playback device.");
  }

  return {
    connect: async () => {
      await player.connect();
    },
    disconnect: () => {
      for (const [event, listener] of listeners) {
        player.removeListener?.(event, listener);
      }
      listeners.length = 0;
      player.disconnect();
    },
    activate: async () => {
      await player.activateElement();
    },
    currentState: () => player.getCurrentState(),
    getVolume: () => player.getVolume?.() ?? Promise.resolve(DEFAULT_VOLUME),
  };
}
