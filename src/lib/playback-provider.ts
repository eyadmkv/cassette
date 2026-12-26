export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  durationMs: number;
};

export type PlaybackSnapshot = {
  connected: boolean;
  playing: boolean;
  track: Track | null;
  progressMs: number;
  volume: number;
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
}
