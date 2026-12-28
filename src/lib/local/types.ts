/**
 * The shapes the local-library commands answer with, in one place, so no screen invents its own.
 *
 * These mirror `src-tauri/src/local/scan.rs` field for field. A local track's id is its path: it
 * is the only thing about a file on disk that is stable between scans and unique without a
 * database. It is deliberately not a Spotify URI, and it never reaches `Track.id`.
 */
export type LocalTrack = {
  id: string;
  path: string;
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  /** Album artist and album, lower-cased: what the artwork cache is keyed by. */
  albumKey: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  durationMs: number;
  /** The cached cover for this album, if the file carried one. */
  artwork?: string;
  /** A lyrics file beside the track. Reading it is not this module's job. */
  lyrics?: string;
  /** The fields that came from the path rather than from a tag. */
  guessed: string[];
};

/** A file the scan could not read, and why. One of these never stops a scan. */
export type ScanError = { path: string; message: string };

/** What one scan did. */
export type ScanReport = {
  folder: string;
  tracks: LocalTrack[];
  added: number;
  changed: number;
  removed: number;
  /** Files whose tags were opened on this scan. A second scan of an unchanged folder reads none. */
  read: number;
  /** Files carried over from the index without being opened. */
  reused: number;
  unreadable: ScanError[];
};

/** One page of the index. */
export type TrackPage = {
  tracks: LocalTrack[];
  total: number;
  offset: number;
};
