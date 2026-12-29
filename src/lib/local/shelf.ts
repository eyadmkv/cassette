/**
 * How a local album meets the shelf.
 *
 * Grouping is not here: an album tag names the grouping, and an untagged file files under its
 * folder in the scan, which is where the paths are and which lets the album list page. What is
 * here is the naming, because a name is a printed thing and the spine and the album page must not
 * disagree about it, and the merge, because that is a comparison against Spotify's data.
 */
import type { AlbumSummary, LocalTrack } from "./types";
import { nameFolder, pathSegments, writtenName } from "../local-name";

/** Fold a name for comparison: case, surrounding space and runs of space do not make a new album. */
export function fold(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A Spotify album the shelf already holds, as the merge rule needs to see it. */
export type SpotifyAlbumFace = { id: string; name: string; artists: string };

/** A local album, as the merge rule needs to see it. */
export type LocalAlbumFace = {
  albumKey: string;
  album: string;
  albumArtist: string;
  tracks: number;
  /** The cached cover the scan pulled out, if the files carried one. */
  artwork?: string;
  /** The folder a folder tape is, which is what its name is made from. */
  folder?: string;
};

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

/**
 * The spine's two lines for a local album.
 *
 * A tagged album prints its tag and its album artist. A folder tape has neither, so its name comes
 * from its path through the same rules the shelf uses for any folder: the nearest segment that is
 * not generic is the title, and the folder it was found in is the second line, with the count
 * standing in when the title was already specific.
 */
export function albumSpineLines(album: Pick<AlbumSummary, "album" | "albumArtist" | "folder" | "tracks" | "discs">): {
  title: string;
  sub: string;
  /** True when line 2 is carrying the path, which is when the count belongs on the album page. */
  subIsPath: boolean;
  /**
   * The label's third line, or null for a home recording, which carries no factory print. A
   * multi-disc album prints the letter of its first disc, because one tape holds the whole release.
   */
  side: string | null;
} {
  const multiDisc = (album.discs ?? 1) > 1;
  const side = multiDisc ? "SIDE A" : null;
  if (album.album.trim()) {
    return { title: album.album, sub: album.albumArtist.trim() || album.album, subIsPath: false, side };
  }
  const folder = album.folder ?? "";
  const named = nameFolder({ path: folder, count: album.tracks });
  return { title: named.title, sub: named.sub, subIsPath: named.subIsPath, side };
}

/**
 * How many copies of this album live on this computer, when a local album merged into it.
 *
 * The album page asks this of its own record: the merge is a fact about the album, and the page
 * states it in words rather than marking the rows that happen to be local.
 */
export function localCopies(
  albums: readonly LocalAlbumFace[],
  artists: string,
  name: string,
): number | undefined {
  const match = albums.find(
    (album) => fold(album.albumArtist) === fold(artists) && fold(album.album) === fold(name),
  );
  return match && match.tracks > 0 ? match.tracks : undefined;
}

/** The name a single loose file prints when it is the only thing in its folder. */
export function singleFileName(track: LocalTrack, pickedFolder: string): { title: string; sub: string } {
  const written = writtenName(track.path.split(/[\\/]/).pop() ?? track.path);
  const segments = pathSegments(track.path);
  segments.pop();
  const folder = segments[segments.length - 1] || lastSegment(pickedFolder);
  return { title: written.title, sub: written.artist ?? folder };
}

function lastSegment(path: string): string {
  const segments = pathSegments(path);
  return segments[segments.length - 1] ?? "Untitled";
}
