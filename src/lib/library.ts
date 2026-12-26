import type { Track } from "./playback-provider";

export type Shelf = { id: string; name: string; image?: string; load(): Promise<Track[]> };
export type Library = {
  playlists(): Promise<Shelf[]>;
  artists(): Promise<Shelf[]>;
  liked(): Promise<Track[]>;
  top(): Promise<Track[]>;
  recent(): Promise<Track[]>;
  search(query: string): Promise<Track[]>;
};
