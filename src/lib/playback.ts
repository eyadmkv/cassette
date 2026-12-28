/** A track as the interface needs it. `id` is always a Spotify URI. */
export type Track = {
  id: string;
  title: string;
  artist: string;
  /** The first name in Spotify's artist list; `artist` joins them all with commas. */
  primaryArtist?: string;
  album: string;
  albumId?: string;
  /** The source album's disc number, when supplied. */
  discNumber?: number;
  artworkUrl?: string;
  /** Spotify's own web URL, when present in the source payload. */
  spotifyUrl?: string;
  durationMs: number;
  /** Spotify's International Standard Recording Code when present. */
  isrc?: string;
  /** Spotify's 0-100 popularity, when the endpoint returns it. */
  popularity?: number;
};

export type Repeat = "off" | "all" | "one";

export type PlaybackDevice = {
  name: string;
  /** True when Spotify identifies this active device as Cassette. */
  isLocal: boolean;
};

export const shouldOfferPlayHere = (activeDevice: PlaybackDevice | null): boolean =>
  activeDevice !== null && !activeDevice.isLocal;

export type Connection =
  | "unconfigured"
  | "signed-out"
  | "authorizing"
  | "connecting"
  | "ready"
  | "error";

export type PlaybackSnapshot = {
  connection: Connection;
  /** The device currently reported as active by the engine, when one is active. */
  activeDevice: PlaybackDevice | null;
  /** True while a playback command is in flight, so controls can show it. */
  pending: boolean;
  playing: boolean;
  track: Track | null;
  /** Current playback position in milliseconds. */
  positionMs: number;
  /**
   * Where `positionMs` was measured and how fast it is moving, so a reader can work out
   * the position between reports instead of stepping with them.
   */
  positionAnchor?: { positionMs: number; atMs: number; speed: number };
  durationMs: number;
  volume: number;
  shuffle: boolean;
  repeat: Repeat;
  /** Set when the user must do something: reconnect, wait, or check Premium. */
  message?: string;
};

export const emptySnapshot: PlaybackSnapshot = {
  connection: "unconfigured",
  activeDevice: null,
  pending: false,
  playing: false,
  track: null,
  positionMs: 0,
  durationMs: 0,
  volume: 1,
  shuffle: false,
  repeat: "off",
};

/** The single playback boundary used by the app. */
export interface PlaybackEngine {
  start(): Promise<void>;
  stop(): Promise<void>;
  getSnapshot(): Promise<PlaybackSnapshot>;
  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void;
  play(): Promise<void>;
  /** Move playback from another active Spotify device to Cassette. */
  playHere(): Promise<void>;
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
