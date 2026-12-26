/** A track as the interface needs it. `id` is always a Spotify URI. */
export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  artworkUrl?: string;
  durationMs: number;
  /** Spotify's 0-100 popularity, when the endpoint returns it. */
  popularity?: number;
};

export type Repeat = "off" | "all" | "one";

/**
 * The connection is a sequence, not a boolean. These are the states the interface
 * is allowed to show, and each one has a different recovery action.
 */
export type Connection =
  /** No Client ID saved yet. */
  | "unconfigured"
  /** Client ID saved, no Spotify session. */
  | "signed-out"
  /** Waiting for the user to finish in the browser. */
  | "authorizing"
  /** Authorised, but Cassette's own playback device is not registered yet. */
  | "connecting"
  /** Cassette is a registered Spotify Connect device. */
  | "ready"
  /** Something failed; `message` says what and what to do. */
  | "error";

export type PlaybackSnapshot = {
  connection: Connection;
  /** Spotify device id for Cassette's own player, once it is ready. */
  deviceId: string | null;
  /** True while a playback command is in flight, so controls can show it. */
  pending: boolean;
  playing: boolean;
  track: Track | null;
  progressMs: number;
  durationMs: number;
  volume: number;
  shuffle: boolean;
  repeat: Repeat;
  /** Set when the user must do something: reconnect, wait, or check Premium. */
  message?: string;
  /** True when another Spotify device is the active one, not Cassette. */
  externalDevice?: string;
};

export const emptySnapshot: PlaybackSnapshot = {
  connection: "unconfigured",
  deviceId: null,
  pending: false,
  playing: false,
  track: null,
  progressMs: 0,
  durationMs: 0,
  volume: 1,
  shuffle: false,
  repeat: "off",
};

export interface PlaybackProvider {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getSnapshot(): Promise<PlaybackSnapshot>;
  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void;
  play(): Promise<void>;
  pause(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  /** Play a list of track URIs, starting at `startUri` when given. */
  playTracks(uris: string[], startUri?: string): Promise<void>;
  /** Play an album, artist or playlist by its Spotify URI. */
  playContext(uri: string): Promise<void>;
  enqueue(uri: string): Promise<void>;
  setShuffle(on: boolean): Promise<void>;
  setRepeat(mode: Repeat): Promise<void>;
}
