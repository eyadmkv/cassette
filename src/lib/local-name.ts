/**
 * What a local tape is called, and what its spine prints.
 *
 * A local item has no catalogue to ask, so its name comes from the file: a tag when there is one,
 * the filename when there is not, and the folder for anything that belongs to no album. The shelf
 * and the album page both read a name from here, so they cannot disagree about it.
 *
 * Nothing here touches the window or the disk, so every rule is testable without a single file.
 */

/** What a filename says about itself once the parts that are filing, not naming, are gone. */
export type WrittenName = {
  title: string;
  /** The artist, only when the filename itself carried one as `Artist - Title`. */
  artist?: string;
};

/** A name that came out empty after the transform still has to print something. */
export const UNTITLED = "Untitled";

/** A filename whose last dot is followed by 1 to 5 letters or digits is carrying an extension. */
const EXTENSION = /\.([A-Za-z0-9]{1,5})$/;

/**
 * A leading track number, as files are named by rippers and by hand: `01 -`, `01.`, `01_`,
 * `1)`, `A1 `, `B02-`. It says where the file sits in a folder, not what it is called.
 */
const TRACK_NUMBER = /^\s*(?:\d{1,3}|[A-D]\d{1,2})\s*[-._)\]]\s+/;

/** The separator a person types when they mean "this is the artist, that is the title". */
const DASH = " - ";

/** A left side longer than this is a sentence that happens to contain a dash, not an artist. */
const ARTIST_LIMIT = 40;

/**
 * The filename as the shelf prints it.
 *
 * Applied once, on ingest, and stored: the shelf and the album page read the same string, so a
 * second pass over an already-transformed name would have to change nothing. It does, because
 * every step below is idempotent on its own output.
 *
 * Nothing is retyped. No title case, no smart quotes, no expanded abbreviations: the person wrote
 * the filename, and the shelf prints it.
 */
export function writtenName(filename: string): WrittenName {
  const withoutExtension = filename.replace(EXTENSION, "");
  const withoutNumber = withoutExtension.replace(TRACK_NUMBER, "");
  const cleaned = tidy(withoutNumber);
  const parts = cleaned.split(DASH);
  if (parts.length === 2 && parts[0].length <= ARTIST_LIMIT) {
    const artist = tidy(parts[0]);
    const title = tidy(parts[1]);
    // A dash with nothing on one side is punctuation, not a split.
    if (artist && title) return { title, artist };
  }
  return { title: cleaned || UNTITLED };
}

/** Underscores become spaces, runs of whitespace collapse, and the ends are trimmed. */
function tidy(value: string): string {
  return value.replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Folder names that say where music lands rather than what it is.
 *
 * One constant, case-folded and trimmed when compared, and it can grow. A folder called `Music`
 * is the place a person keeps music, not the name of a tape: a spine reading `Music` says nothing
 * that the shelf does not already say.
 */
export const GENERIC_FOLDERS: readonly string[] = [
  "music",
  "my music",
  "downloads",
  "desktop",
  "documents",
  "audio",
  "songs",
  "tracks",
  "mp3",
  "mp3s",
  "itunes",
  "itunes media",
  "media",
  "library",
  "music library",
  "new folder",
  "untitled folder",
  "shared",
  "backup",
  "files",
  "spotify",
];

const GENERIC = new Set(GENERIC_FOLDERS.map((name) => name.toLowerCase()));

export function isGenericFolder(segment: string): boolean {
  return GENERIC.has(segment.trim().toLowerCase());
}

/** The segments of a path, with the empties that a leading or trailing separator leaves. */
export function pathSegments(path: string): string[] {
  return path.split(/[\\/]+/).filter((segment) => segment.trim().length > 0);
}

/** What a folder tape prints on its spine, and whether line 2 is carrying the path. */
export type FolderName = {
  title: string;
  /** Line 2: the folder the tape was found in, or how many tracks it holds. */
  sub: string;
  /** True when `sub` is a path, which moves the count to the album page's print line. */
  subIsPath: boolean;
  /** The full relative path, for the spine's `title` and `aria-label`. */
  full: string;
};

/** One folder that will become a tape. */
export type FolderEntry = { path: string; count: number };

/**
 * The spine lines for one folder, before any other folder is considered.
 *
 * Line 1 is the nearest segment that is not generic, line 2 is the folder the tape was found in
 * when line 1 was already specific, and the count when it was not. A generic name never prints
 * alone as a title: `Music` under `Eyad` is `Eyad` / `Music`, not `Music`.
 */
export function nameFolder(entry: FolderEntry): FolderName {
  const segments = pathSegments(entry.path);
  const full = segments.join("/");
  const last = segments[segments.length - 1] ?? "";
  const countLine = `${entry.count} ${entry.count === 1 ? "track" : "tracks"}`;
  if (!isGenericFolder(last)) {
    return { title: last || UNTITLED, sub: countLine, subIsPath: false, full };
  }
  // The nearest non-generic segment toward the root is the name; everything generic between it
  // and the end is filing, and only the deepest one is worth printing.
  let named = -1;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    if (!isGenericFolder(segments[index])) {
      named = index;
      break;
    }
  }
  if (named < 0) {
    // Every segment is generic, so the path has nothing better to offer than its own tail.
    return { title: last || UNTITLED, sub: countLine, subIsPath: false, full };
  }
  return { title: segments[named], sub: last, subIsPath: true, full };
}

/**
 * Every folder tape's spine lines, with line 2 grown toward the picked folder until the pair is
 * unique.
 *
 * Two folders called `Music` under different parents would otherwise print the same two lines and
 * be indistinguishable on the shelf. Growing line 2 one segment at a time is enough to separate
 * them, and it stops growing the moment it has.
 */
export function nameFolders(entries: readonly FolderEntry[]): Map<string, FolderName> {
  const named = new Map<string, FolderName>(entries.map((entry) => [entry.path, nameFolder(entry)]));
  // Grow every colliding pair by one segment per round, and stop as soon as the shelf can tell
  // them apart. A path is finite, so this settles; the guard is for a caller that hands in the
  // same path twice, which a scan cannot produce.
  for (let round = 0; round < 64; round += 1) {
    const groups = new Map<string, string[]>();
    for (const [path, name] of named) {
      const key = `${name.title}\u0000${name.sub}`;
      const held = groups.get(key);
      if (held) held.push(path);
      else groups.set(key, [path]);
    }
    let changed = false;
    for (const paths of groups.values()) {
      if (paths.length < 2) continue;
      for (const path of paths) {
        const grown = growOneSegment(named.get(path) as FolderName);
        if (grown) {
          named.set(path, grown);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return named;
}

/**
 * Line 2 with one more segment toward the picked folder. The last resort is the full path, which
 * is unique because a folder path is.
 */
function growOneSegment(name: FolderName): FolderName | null {
  const segments = pathSegments(name.full);
  const take = pathSegments(name.sub).length + 1;
  if (take > segments.length) return null;
  return { ...name, sub: segments.slice(segments.length - take).join("/"), subIsPath: true };
}
