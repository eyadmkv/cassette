// Spotify payloads arrive as `unknown`. Nothing in the app trusts a field until
// it has been through one of these normalisers, which return `null` rather than
// throwing so one malformed row cannot take down a whole view.
import type { Track } from "../playback";

export type Image = { url: string; width?: number; height?: number };

export type Album = {
  id: string;
  uri: string;
  name: string;
  artists: string;
  albumType?: string;
  releaseDate?: string;
  releasePrecision?: "year" | "month" | "day";
  totalTracks?: number;
  image?: string;
  spineImage?: string;
  /** The cover variant for a 48px row thumbnail in search. */
  thumbImage?: string;
  /** The cover variant for the 160px lead card at the head of a search. */
  leadImage?: string;
  /** When the album was saved, as Spotify sent it. Only saved albums have one. */
  addedAt?: string;
  /**
   * The album's artist ids, in the order Spotify listed the credits. Kept because a
   * shelf filed by artist needs to open that artist's page, and a joined name cannot.
   */
  artistIds?: string[];
};

export type Artist = {
  id: string;
  uri: string;
  name: string;
  image?: string;
  /** The image variant for a 48px row thumbnail in search. */
  thumbImage?: string;
  /** The image variant for the 160px lead card at the head of a search. */
  leadImage?: string;
  popularity?: number;
  genres: string[];
};

export type Playlist = {
  id: string;
  uri: string;
  name: string;
  owner?: string;
  description?: string;
  image?: string;
  /** The cover variant for a tape's face on the shelf, where the surface is about 110px wide. */
  spineImage?: string;
  /** The cover variant for a 48px row thumbnail in search. */
  thumbImage?: string;
  /** The cover variant for the 160px lead card at the head of a search. */
  leadImage?: string;
  trackCount?: number;
};

export type Page<T> = { items: T[]; total: number; offset: number };

/** "spotify:album:abc" -> "abc". Spotify returns both forms; either can be used. */
const bareId = (value: string | undefined): string | undefined =>
  value ? value.split(":").pop() : undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The largest image Spotify offers, which is what a desktop window wants. */
export function bestImage(value: unknown): string | undefined {
  const images = arr(value)
    .map((entry) => (isRecord(entry) ? { url: text(entry.url), w: num(entry.width) ?? 0 } : null))
    .filter((entry): entry is { url: string; w: number } => Boolean(entry?.url));
  if (!images.length) return undefined;
  return images.sort((a, b) => b.w - a.w)[0].url;
}

/**
 * The smallest image variant that still fills a surface `minWidth` device pixels wide.
 *
 * Spotify offers the same cover at a few fixed widths, and asking for the largest one everywhere
 * is what makes a shelf of tapes cost far more memory than the pixels it draws: a 640px cover
 * decoded for a 110px face is 1.6 MB of bitmap where 0.36 MB would look the same. A surface picks
 * the variant nearest its own size, and takes the largest only when nothing is big enough.
 */
export function imageAtLeast(value: unknown, minWidth: number): string | undefined {
  const images = arr(value)
    .map((entry) => {
      if (!isRecord(entry)) return null;
      const width = num(entry.width) ?? num(entry.height) ?? 0;
      const height = num(entry.height) ?? width;
      return { url: text(entry.url), width, height };
    })
    .filter((entry): entry is { url: string; width: number; height: number } => entry !== null && typeof entry.url === "string");
  if (!images.length) return undefined;
  const enough = images.filter((entry) => entry.width >= minWidth && entry.height >= minWidth);
  if (!enough.length) return images.sort((a, b) => b.width - a.width)[0].url;
  return enough.sort((a, b) => a.width - b.width)[0].url;
}

/** Pick a cover variant that can fill the shelf's 120px cover crop at 2x. */
export function spineImage(value: unknown): string | undefined {
  return imageAtLeast(value, 240);
}

/** Pick an image variant for a 48px row thumbnail at 2x. */
export function thumbImage(value: unknown): string | undefined {
  return imageAtLeast(value, 96);
}

/**
 * Pick a cover variant for the lead card at the head of a search: 160px drawn at 2x is 320, and
 * the 300 variant is the nearest below it. The 640 is what `image` carries, and using it here
 * spends four times the bytes of the one image every result leads with for pixels nobody sees.
 */
export function leadImage(value: unknown): string | undefined {
  return imageAtLeast(value, 300);
}

const namesOf = (value: unknown): string =>
  arr(value)
    .map((entry) => (isRecord(entry) ? text(entry.name) : undefined))
    .filter((name): name is string => Boolean(name))
    .join(", ");

const idsOf = (value: unknown): string[] | undefined => {
  const ids = arr(value)
    .map((entry) => (isRecord(entry) ? text(entry.id) : undefined))
    .filter((id): id is string => Boolean(id));
  return ids.length ? ids : undefined;
};

const firstNameOf = (value: unknown): string | undefined => {
  const first = arr(value)[0];
  return isRecord(first) ? text(first.name) : undefined;
};

/** Spotify's own web URL for a piece of content, or nothing if it is not one. */
export const spotifyContentUrl = (value: unknown): string | undefined => {
  const candidate = text(value);
  if (!candidate || candidate !== candidate.trim()) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.origin === "https://open.spotify.com" && !parsed.username && !parsed.password) {
      return candidate;
    }
  } catch {
    // A bad external link should not reach the UI or the native opener.
  }
  return undefined;
};

export function toTrack(raw: unknown, fallbackAlbum?: unknown): Track | null {
  if (!isRecord(raw)) return null;
  // `id` is what goes in a URL and `uri` is what goes to the player. Spotify
  // returns both; collapsing them makes every detail request use a URI.
  const id = text(raw.uri) ?? text(raw.id);
  const title = text(raw.name);
  if (!id || !title) return null;
  const album = isRecord(raw.album) ? raw.album : fallbackAlbum;
  const externalUrls = isRecord(raw.external_urls) ? raw.external_urls : undefined;
  const externalIds = isRecord(raw.external_ids) ? raw.external_ids : undefined;
  const durationMs = num(raw.duration_ms) ?? 0;
  const discNumber = num(raw.disc_number);
  return {
    id,
    title,
    artist: namesOf(raw.artists) || "Unknown artist",
    primaryArtist: firstNameOf(raw.artists),
    album: isRecord(album) ? (text(album.name) ?? "") : "",
    albumId: isRecord(album) && text(album.uri) ? text(album.uri) : undefined,
    discNumber: Number.isInteger(discNumber) && (discNumber ?? 0) >= 1 ? discNumber : undefined,
    artworkUrl: isRecord(album) ? bestImage(album.images) : undefined,
    leadArtworkUrl: isRecord(album) ? leadImage(album.images) : undefined,
    spotifyUrl: spotifyContentUrl(externalUrls?.spotify),
    durationMs,
    isrc: text(externalIds?.isrc),
    popularity: num(raw.popularity),
  };
}

export function toAlbum(raw: unknown): Album | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id) ?? bareId(text(raw.uri));
  const uri = text(raw.uri) ?? (id ? `spotify:album:${id}` : undefined);
  const name = text(raw.name);
  if (!id || !uri || !name) return null;
  const precision = text(raw.release_date_precision);
  return {
    id,
    uri,
    name,
    artists: namesOf(raw.artists) || "Unknown artist",
    albumType: text(raw.album_type),
    releaseDate: text(raw.release_date),
    releasePrecision:
      precision === "year" || precision === "month" || precision === "day" ? precision : undefined,
    totalTracks: num(raw.total_tracks),
    image: bestImage(raw.images),
    spineImage: spineImage(raw.images),
    thumbImage: thumbImage(raw.images),
    leadImage: leadImage(raw.images),
    artistIds: idsOf(raw.artists),
  };
}

/** `/me/albums` wraps each album with the date it was saved. */
export function toSavedAlbum(raw: unknown): Album | null {
  if (!isRecord(raw)) return null;
  const album = toAlbum("album" in raw ? raw.album : raw);
  return album && { ...album, addedAt: text(raw.added_at) };
}

export function toArtist(raw: unknown): Artist | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id) ?? bareId(text(raw.uri));
  const uri = text(raw.uri) ?? (id ? `spotify:artist:${id}` : undefined);
  const name = text(raw.name);
  if (!id || !uri || !name) return null;
  return {
    id,
    uri,
    name,
    image: bestImage(raw.images),
    thumbImage: thumbImage(raw.images),
    leadImage: leadImage(raw.images),
    popularity: num(raw.popularity),
    genres: arr(raw.genres).filter((g): g is string => typeof g === "string"),
  };
}

export function toPlaylist(raw: unknown): Playlist | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id) ?? bareId(text(raw.uri));
  const uri = text(raw.uri) ?? (id ? `spotify:playlist:${id}` : undefined);
  const name = text(raw.name);
  if (!id || !uri || !name) return null;
  const owner = isRecord(raw.owner) ? text(raw.owner.display_name) ?? text(raw.owner.id) : undefined;
  const counts = isRecord(raw.tracks) ? raw.tracks : isRecord(raw.items) ? raw.items : undefined;
  return {
    id,
    uri,
    name,
    owner,
    description: text(raw.description),
    image: bestImage(raw.images),
    spineImage: spineImage(raw.images),
    thumbImage: thumbImage(raw.images),
    leadImage: leadImage(raw.images),
    trackCount: counts ? num(counts.total) : undefined,
  };
}

/** Read a paged Spotify collection without assuming its exact shape. */
export function pageOf<T>(raw: unknown, map: (entry: unknown) => T | null, offset = 0): Page<T> {
  if (!isRecord(raw)) return { items: [], total: 0, offset };
  const items = arr(raw.items)
    .map(map)
    .filter((item): item is T => item !== null);
  return { items, total: num(raw.total) ?? items.length, offset };
}

/** Playlist and album track lists wrap each entry in `{item}` or `{track}`. */
export function unwrapEntry(entry: unknown): unknown {
  if (!isRecord(entry)) return null;
  if ("item" in entry) return entry.item;
  if ("track" in entry) return entry.track;
  return entry;
}
