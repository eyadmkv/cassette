/**
 * The crate: the records on the shelf filed by artist, the way a shop files a crate.
 *
 * A letter divider opens each letter, an artist tab follows it, and that artist's
 * records stand behind the tab in the order the shelf already had them. Nothing here
 * fetches or renders: this is the filing, so it can be tested without a window.
 *
 * Arabic is filed, not parked. The library this shelf is for is full of Arabic
 * artists, so an Arabic name is filed under the Latin letter its first letter
 * transliterates to, and its label is left exactly as Spotify spelled it.
 */
import { normalizeShelfLetters, type LetterIndex, type ShelfLetter } from "./shelf-index";
import type { Album } from "./spotify/types";

export type CrateItem =
  | { kind: "letter"; key: string; letter: ShelfLetter }
  | { kind: "artist"; key: string; artist: string; artistId?: string; records: number }
  | { kind: "album"; key: string; album: Album; artist: string };

export type Crate = {
  items: CrateItem[];
  /** The A–Z rail's index: how many records a letter holds and where its divider sits. */
  letters: LetterIndex;
  /**
   * Records filed after Z because their artist's name opens with something the rail
   * has no divider for: a digit, or a symbol. Arabic names are not counted here.
   */
  unfiled: number;
};

/**
 * The Latin letter each Arabic letter files under, one row per letter of the Arabic
 * alphabet. It decides a divider and nothing else: the artist's name is never
 * rewritten, and two Arabic letters on one Latin letter simply share a divider.
 */
const ARABIC_FILING: Readonly<Record<string, ShelfLetter>> = {
  "ا": "A", "أ": "A", "إ": "A", "آ": "A",
  "ب": "B",
  "ت": "T", "ث": "T",
  "ج": "G",
  "ح": "H", "خ": "H",
  "د": "D", "ذ": "D",
  "ر": "R",
  "ز": "Z",
  "س": "S", "ش": "S", "ص": "S",
  "ض": "D",
  "ط": "T",
  "ظ": "Z",
  "ع": "A",
  "غ": "G",
  "ف": "F",
  "ق": "Q",
  "ك": "K",
  "ل": "L",
  "م": "M",
  "ن": "N",
  "ه": "H",
  "و": "W",
  "ي": "Y",
};

/** Sort on the name with its accents removed, so "Édith" files with E and not after Z. */
const sortKey = (value: string): string => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/**
 * The letter this artist files under, taken from the name's own first character.
 *
 * `firstShelfLetter` is the wrong tool here: it strips everything that is not A-Z,
 * so "50 Cent" would file under C and "أمل" under the first Latin letter in the name.
 * A divider is only honest when the name really starts with that letter, so an
 * Arabic letter is transliterated through the table above, and anything else,
 * a digit or a symbol, returns undefined and files after Z.
 */
export function crateLetter(artist: string): ShelfLetter | undefined {
  const first = artist.normalize("NFD").replace(/\p{M}/gu, "").trim().charAt(0).toUpperCase();
  if (/^[A-Z]$/.test(first)) return first as ShelfLetter;
  return ARABIC_FILING[first];
}

/** The artist as the tab should read it: the first credit, without the feature list. */
export function crateArtist(album: Album): string {
  const first = album.artists.split(",")[0]?.trim();
  return first || album.artists.trim() || "Unknown artist";
}

/** After Z, so records the rail cannot reach sit at the end and never split a letter. */
const UNFILED_RANK = "ZZZ";

/** The two orders the data supports. There is no "recently played": nothing records it. */
export type CrateOrder = "artist" | "records";

/**
 * One cover per artist for the crate's palettes.
 *
 * A spine is a strip of ink, so the colours can come from the 300 variant; the front record is a
 * sleeve and keeps the largest, which is why this is a map of its own rather than the crate's art
 * map. Pass the front artist's key and that one artist samples the largest, because the crate is
 * decoding it for the sleeve anyway. An album that arrived without a size ladder falls back to
 * the largest, exactly as it did before there was a choice.
 */
export function cratePaletteArt(crate: Crate, keepLargest?: string): Map<string, string | undefined> {
  const images = new Map<string, string | undefined>();
  let artist: string | null = null;
  for (const item of crate.items) {
    if (item.kind === "artist") artist = item.key;
    else if (item.kind === "letter") artist = null;
    else if (artist && !images.get(artist)) {
      // The record standing at the front is already decoded at its largest for the sleeve, so its
      // palette reads that same file rather than paying a second, smaller decode to save nothing.
      const largest = artist === keepLargest;
      images.set(artist, largest ? item.album.image : item.album.spineImage ?? item.album.image);
    }
  }
  return images;
}

export function buildCrate(albums: readonly Album[], order: CrateOrder = "artist"): Crate {
  const groups = new Map<string, { artist: string; artistId?: string; albums: Album[]; credited: boolean }>();
  for (const album of albums) {
    const artist = crateArtist(album);
    // One artist is one tab, whether or not Spotify sent an id for it.
    const artistId = album.artistIds?.[0];
    const key = artistId ?? `name:${sortKey(artist)}`;
    const held = groups.get(key);
    if (held) held.albums.push(album);
    else groups.set(key, { artist, artistId, albums: [album], credited: album.artists.trim() !== "" });
  }

  const filing = [...groups.entries()].map(([key, group]) => {
    const letter = group.credited ? crateLetter(group.artist) : undefined;
    return { key, group, letter, rank: letter ?? UNFILED_RANK, name: sortKey(group.artist) };
  });
  // The letter first, then the name. Sorting by name alone would let an Arabic name
  // filed under A fall between two B names and open a second A divider. Most records is a
  // different filing entirely: the count decides, the name breaks a tie, and there are no
  // letters, because the run is no longer in letter order.
  if (order === "records") {
    filing.sort((a, b) => b.group.albums.length - a.group.albums.length || a.name.localeCompare(b.name));
  } else {
    filing.sort((a, b) => a.rank.localeCompare(b.rank) || a.name.localeCompare(b.name));
  }

  const items: CrateItem[] = [];
  const letters: LetterIndex = {};
  let unfiled = 0;

  const pushRecords = (group: (typeof filing)[number]["group"]) => {
    items.push({
      kind: "artist",
      key: `artist:${group.artistId ?? sortKey(group.artist)}`,
      artist: group.artist,
      ...(group.artistId ? { artistId: group.artistId } : {}),
      records: group.albums.length,
    });
    for (const album of group.albums) {
      items.push({ kind: "album", key: `album:${album.id}`, album, artist: group.artist });
    }
  };

  for (const entry of filing) {
    const { group } = entry;
    const letter = order === "records" ? undefined : entry.letter;
    if (!letter) {
      // After every lettered record, and never under a letter it does not start with.
      unfiled += group.albums.length;
      pushRecords(group);
      continue;
    }
    const at = letters[letter];
    if (at) {
      letters[letter] = { count: at.count + group.albums.length, firstIndex: at.firstIndex };
    } else {
      // The rail lands on the divider, so the divider's own index is what it records.
      letters[letter] = { count: group.albums.length, firstIndex: items.length };
      items.push({ kind: "letter", key: `letter:${letter}`, letter });
    }
    pushRecords(group);
  }

  return { items, letters, unfiled };
}

/** The records the crate holds, in crate order, for callers that only want the tapes. */
export function crateAlbums(crate: Crate): Album[] {
  return crate.items.flatMap((item) => (item.kind === "album" ? [item.album] : []));
}

/** Where the rail should land for a typed prefix: the first artist tab that matches. */
export function cratePrefixIndex(crate: Crate, query: string): number {
  const prefix = normalizeShelfLetters(query);
  if (!prefix) return -1;
  return crate.items.findIndex(
    (item) => item.kind === "artist" && normalizeShelfLetters(item.artist).startsWith(prefix),
  );
}
