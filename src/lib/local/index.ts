/**
 * The local library as data: what a scan means, and the order and pages a screen asks for.
 *
 * Nothing here calls the window, so every rule below is testable without Tauri and without a
 * single audio file. The Rust side answers with the complete index for the folder it scanned;
 * this file decides how that meets an index it already had, and how the result is read.
 */
import type { AlbumSummary, LocalTrack, ScanReport } from "./types";

/** Is this path inside that folder? Compared as a path, not as a string: `/music` does not own
 *  `/musicology`. */
export function isInside(folder: string, path: string): boolean {
  const base = folder.replace(/[\\/]+$/, "").toLowerCase();
  if (!base) return false;
  const file = path.toLowerCase();
  return file === base || file.startsWith(`${base}/`) || file.startsWith(`${base}\\`);
}

/** One entry per path. A later entry replaces an earlier one and keeps its place. */
export function dedupe(tracks: LocalTrack[]): LocalTrack[] {
  const byPath = new Map<string, LocalTrack>();
  for (const track of tracks) byPath.set(track.path, track);
  return [...byPath.values()];
}

/**
 * Fold a scan into the index. The scan is the truth for the folder it covers, so a file it no
 * longer lists leaves the index; tracks from other folders are untouched.
 */
export function applyScan(index: LocalTrack[], report: ScanReport): LocalTrack[] {
  const elsewhere = index.filter((track) => !isInside(report.folder, track.path));
  return dedupe([...elsewhere, ...report.tracks]);
}

/** Album artist, then album, then disc, then track. Anything missing sorts last, never first. */
const order = (value: number | undefined): number => (value === undefined ? Number.MAX_SAFE_INTEGER : value);

export function compareTracks(left: LocalTrack, right: LocalTrack): number {
  const byArtist = left.albumArtist.localeCompare(right.albumArtist, undefined, { sensitivity: "base" });
  if (byArtist !== 0) return byArtist;
  const byAlbum = left.album.localeCompare(right.album, undefined, { sensitivity: "base" });
  if (byAlbum !== 0) return byAlbum;
  const byDisc = order(left.discNumber) - order(right.discNumber);
  if (byDisc !== 0) return byDisc;
  const byTrack = order(left.trackNumber) - order(right.trackNumber);
  if (byTrack !== 0) return byTrack;
  const byTitle = left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
  if (byTitle !== 0) return byTitle;
  return left.path.localeCompare(right.path);
}

export function sortTracks(tracks: LocalTrack[]): LocalTrack[] {
  return [...tracks].sort(compareTracks);
}

/** One page, with the offset the next page starts at, or null at the end. */
export function pageOf(
  tracks: LocalTrack[],
  offset = 0,
  limit = 100,
): { items: LocalTrack[]; total: number; offset: number; next: number | null } {
  const start = Math.max(0, Math.min(offset, tracks.length));
  const size = Math.max(1, limit);
  const items = tracks.slice(start, start + size);
  const next = start + items.length < tracks.length ? start + items.length : null;
  return { items, total: tracks.length, offset: start, next };
}

/** The tracks of one album, in playing order, which is how an album is opened. */
export function albumTracks(tracks: LocalTrack[], albumKey: string): LocalTrack[] {
  return sortTracks(tracks.filter((track) => track.albumKey === albumKey));
}

/** Every album in the library, one entry per album key, in the same order as the tracks. */
export function albums(tracks: LocalTrack[]): { albumKey: string; album: string; albumArtist: string; artwork?: string }[] {
  const seen = new Map<string, { albumKey: string; album: string; albumArtist: string; artwork?: string }>();
  for (const track of sortTracks(tracks)) {
    const known = seen.get(track.albumKey);
    if (known) {
      // One track of an album carrying the cover is enough: the others were tagged without it.
      if (!known.artwork && track.artwork) known.artwork = track.artwork;
      continue;
    }
    seen.set(track.albumKey, {
      albumKey: track.albumKey,
      album: track.album,
      albumArtist: track.albumArtist,
      ...(track.artwork ? { artwork: track.artwork } : {}),
    });
  }
  return [...seen.values()];
}

/**
 * The A-Z rail, indexing albums rather than tracks: the crate pages over albums, so pressing a
 * letter has to land on the first album filed under it. An artist whose name opens with a digit
 * or a symbol has no letter and files under #, exactly as the crate's own rail does.
 */
export function albumRail(albums: readonly AlbumSummary[]): Record<string, { firstIndex: number; count: number }> {
  const rail: Record<string, { firstIndex: number; count: number }> = {};
  albums.forEach((album, index) => {
    const first = album.albumArtist.trim().charAt(0).toUpperCase();
    const letter = /^[A-Z]$/.test(first) ? first : "#";
    const held = rail[letter];
    if (held) held.count += 1;
    else rail[letter] = { firstIndex: index, count: 1 };
  });
  return rail;
}
