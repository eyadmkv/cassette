/**
 * How a local library becomes objects on the shelf.
 *
 * The shelf is a shelf of releases, so the unit is a tape, not a file: an album tag makes one, a
 * folder makes one when there is no tag, and a folder never becomes three hundred tapes. The keys
 * here are the only place those groupings are decided, so the shelf, the crate and the album page
 * cannot disagree about what a tape is.
 */
import type { LocalTrack } from "./types";
import { isGenericFolder, nameFolders, pathSegments, writtenName } from "../local-name";

/** Fold a name for comparison: case, surrounding space and runs of space do not make a new album. */
export function fold(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A local album's key: the folded album artist and album, which is what the artwork cache uses. */
export function albumTapeKey(albumArtist: string, album: string): string {
  return `local:album:${fold(albumArtist)}|${fold(album)}`;
}

/** A folder's key: the folder's path relative to the folder the person picked. */
export function folderTapeKey(relativePath: string): string {
  return `local:folder:${fold(pathSegments(relativePath).join("/"))}`;
}

/** The path of a file inside the folder the person picked, which is how a folder tape is found. */
export function relativeFolder(folder: string, path: string): string {
  const base = folder.replace(/[\\/]+$/, "");
  const inside = path.slice(base.length).replace(/^[\\/]+/, "");
  const segments = pathSegments(inside);
  segments.pop();
  return segments.join("/");
}

/** Did this track's album come from a tag, or from the path? */
export function hasAlbumTag(track: LocalTrack): boolean {
  return Boolean(track.album.trim()) && !track.guessed.includes("album");
}

/** One tape made of files that belong to no album: a folder of loose tracks. */
export type FolderTape = {
  key: string;
  folder: string;
  title: string;
  sub: string;
  subIsPath: boolean;
  full: string;
  tracks: LocalTrack[];
};

/**
 * Every folder tape in the library, one per folder that holds tracks belonging to no album.
 *
 * A tape is a released grouping: the album tag when there is one, the folder when there is not.
 * Three hundred files in one folder are one tape, not three hundred.
 */
export function folderTapes(tracks: readonly LocalTrack[], pickedFolder: string): FolderTape[] {
  const byFolder = new Map<string, LocalTrack[]>();
  for (const track of tracks) {
    if (hasAlbumTag(track)) continue;
    const folder = relativeFolder(pickedFolder, track.path);
    const held = byFolder.get(folder);
    if (held) held.push(track);
    else byFolder.set(folder, [track]);
  }
  // Naming reads the whole path, not just the part inside the picked folder: a folder called
  // `Music` needs the segment above it to say whose music it is, and a file sitting directly in
  // the picked folder has no relative path at all. The key stays relative, so moving the picked
  // folder does not make every tape new.
  const namedPath = (folder: string): string => [pickedFolder.replace(/[\\/]+$/, ""), folder].filter(Boolean).join("/");
  const entries = [...byFolder.entries()].map(([folder, held]) => ({ path: namedPath(folder), count: held.length }));
  const names = nameFolders(entries);
  return [...byFolder.entries()].map(([folder, held]) => {
    const name = names.get(namedPath(folder));
    const segments = pathSegments(folder);
    return {
      key: folderTapeKey(folder),
      folder,
      // A folder with no path at all is the picked folder itself, and it still needs a name.
      title: name?.title ?? (segments[segments.length - 1] ?? "Untitled"),
      sub: name?.sub ?? `${held.length} ${held.length === 1 ? "track" : "tracks"}`,
      subIsPath: name?.subIsPath ?? false,
      full: name?.full ?? namedPath(folder),
      tracks: held,
    };
  });
}

/**
 * The same song twice in one folder is one track.
 *
 * Two files are the same track when the folded title matches and the durations are within a
 * second. The one kept is the one a person would keep: the lossless copy, then the longer, then
 * the first by path. The other is not silently dropped; it comes back as a duplicate so the
 * skipped list can show the decision.
 */
export function dedupeFolder(tracks: readonly LocalTrack[]): { kept: LocalTrack[]; duplicates: LocalTrack[] } {
  const rank = (path: string): number => {
    const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    if (extension === "flac") return 0;
    if (extension === "wav") return 1;
    if (extension === "m4a") return 2;
    if (extension === "mp3") return 3;
    return 4;
  };
  const better = (left: LocalTrack, right: LocalTrack): boolean => {
    const byRank = rank(left.path) - rank(right.path);
    if (byRank !== 0) return byRank < 0;
    if (left.durationMs !== right.durationMs) return left.durationMs > right.durationMs;
    return left.path < right.path;
  };
  const kept: LocalTrack[] = [];
  const duplicates: LocalTrack[] = [];
  const groups = new Map<string, LocalTrack[]>();
  for (const track of tracks) {
    const key = fold(track.title);
    const held = groups.get(key);
    if (held) held.push(track);
    else groups.set(key, [track]);
  }
  for (const group of groups.values()) {
    // Sorted by preference, then walk: anything within a second of a kept copy is the same song.
    const ordered = [...group].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
    const winners: LocalTrack[] = [];
    for (const track of ordered) {
      const same = winners.find((held) => Math.abs(held.durationMs - track.durationMs) <= 1000);
      if (same) duplicates.push(track);
      else winners.push(track);
    }
    kept.push(...winners);
  }
  return { kept, duplicates };
}

/** A Spotify album the shelf already holds, as the merge rule needs to see it. */
export type SpotifyAlbumFace = { id: string; name: string; artists: string };

/** A local album, as the merge rule needs to see it. */
export type LocalAlbumFace = { albumKey: string; album: string; albumArtist: string; tracks: number };

/**
 * Which local albums are their own tape, and which join a Spotify tape.
 *
 * When a local album's folded artist and album equal a Spotify album's, the local one does not
 * become a tape: one album is one object, and the object is the manufactured release, because the
 * shelf is a shelf of releases. A deluxe edition is a different release and does not match.
 */
export function splitMerged(
  local: readonly LocalAlbumFace[],
  spotify: readonly SpotifyAlbumFace[],
): { own: LocalAlbumFace[]; merged: Map<string, LocalAlbumFace> } {
  const bySpotify = new Map<string, string>();
  for (const album of spotify) {
    bySpotify.set(`${fold(album.artists)}|${fold(album.name)}`, album.id);
  }
  const own: LocalAlbumFace[] = [];
  const merged = new Map<string, LocalAlbumFace>();
  for (const album of local) {
    const match = bySpotify.get(`${fold(album.albumArtist)}|${fold(album.album)}`);
    if (match) merged.set(match, album);
    else own.push(album);
  }
  return { own, merged };
}

/** The spine's lines for a local album: the tag, or what the file and its folder say instead. */
export function albumSpineLines(album: LocalAlbumFace, pickedFolder: string): { title: string; sub: string } {
  if (album.album.trim()) {
    return { title: album.album, sub: album.albumArtist.trim() || lastSegment(pickedFolder) };
  }
  return { title: lastSegment(pickedFolder), sub: `${album.tracks} ${album.tracks === 1 ? "track" : "tracks"}` };
}

function lastSegment(path: string): string {
  const segments = pathSegments(path);
  return segments[segments.length - 1] ?? "Untitled";
}

/** The name a single loose file prints when it is the only thing in its folder. */
export function singleFileName(track: LocalTrack, pickedFolder: string): { title: string; sub: string } {
  const written = writtenName(track.path.split(/[\\/]/).pop() ?? track.path);
  const folder = lastSegment(relativeFolder(pickedFolder, track.path)) || lastSegment(pickedFolder);
  return { title: written.title, sub: written.artist ?? folder };
}

/** A folder that is generic still has to print something when it is all a path has. */
export function folderIsOnlyGeneric(path: string): boolean {
  const segments = pathSegments(path);
  return segments.length > 0 && segments.every((segment) => isGenericFolder(segment));
}
