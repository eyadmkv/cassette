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

/** One album in the library: the unit the album view and the crate page over. */
export type AlbumSummary = {
  albumKey: string;
  album: string;
  albumArtist: string;
  /**
   * The folder this album is, when its tracks carry no album tag: a folder of loose tracks is one
   * tape, and its name comes from this path rather than from a tag that does not exist.
   */
  folder?: string;
  /** How many discs the album was released on; a spine prints a side only when there is more than one. */
  discs?: number;
  artwork?: string;
  tracks: number;
};

/**
 * One page of albums. Paging by track would split an album across a page boundary and then sort
 * each page, so half an album lands in one place and half in another; the unit is the album.
 */
export type AlbumPage = {
  albums: AlbumSummary[];
  total: number;
  offset: number;
  next: number | null;
};

/** What the app knows about the chosen folder without scanning it. */
export type LocalStatus = {
  /** The folder the person chose, if any. */
  folder: string | null;
  /** False when that folder has been moved, renamed or unmounted since it was chosen. */
  present: boolean;
  tracks: number;
  albums: number;
  /** When the stored report was written, in seconds since the Unix epoch. */
  scannedAt?: number;
  /** The last scan's report, which survives a restart. */
  report?: ScanReport;
  /** The extensions the scanner reads, so the copy names the real list rather than a copy of it. */
  formats: string[];
};
