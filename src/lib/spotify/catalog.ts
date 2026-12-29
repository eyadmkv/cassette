/**
 * Everything that reads Spotify content. Components never build a URL: they ask
 * this module for a typed page, so a payload change is handled in one place.
 */
import { query, type Api } from "./api";
import { savedIn, saveTrack, unsaveTrack } from "./library";
import { cursorPage, offsetPage, readPaged, type CollectionPage } from "../collection";
import {
  pageOf,
  toAlbum,
  toArtist,
  toPlaylist,
  toSavedAlbum,
  toTrack,
  unwrapEntry,
  type Album,
  type Artist,
  type Page,

  type Playlist,
} from "./types";
import type { Track } from "../playback";

/** Spotify cut the /search limit to 10 in the February 2026 platform update. */
export const SEARCH_PAGE_SIZE = 10;
export const PAGE_SIZE = 50;

/**
 * What each paged endpoint accepts, because Spotify cuts the limit one endpoint at a time:
 * /search went to 10 in the February 2026 update, and /artists/{id}/albums now rejects 50 with
 * "Invalid limit" too. Each entry names the limit we ask for and the smallest we would accept.
 *
 * Only /artists/albums has been observed. 50 is unverified for the other four, so they ask 50
 * and lean on the retry below: a wrong guess costs one extra request, not a page that will not
 * open.
 */
export const PAGE_LIMITS: Record<string, { limit: number; minimum: number }> = {
  "/albums/tracks": { limit: PAGE_SIZE, minimum: 10 },
  "/artists/albums": { limit: 10, minimum: 10 },
  "/playlists/items": { limit: PAGE_SIZE, minimum: 10 },
  "/me/albums": { limit: PAGE_SIZE, minimum: 10 },
  "/me/playlists": { limit: PAGE_SIZE, minimum: 10 },
  "/me/tracks": { limit: PAGE_SIZE, minimum: 10 },
};

/** The smaller limit an endpoint was found to want, for the rest of the session. */
const smallerLimits = new Map<string, number>();

/** A 400 that says the limit is wrong, rather than anything the person could act on. */
export function isInvalidLimit(error: unknown): boolean {
  const failure = error as { status?: number; message?: string; responseBody?: string };
  if (failure?.status !== 400) return false;
  return /invalid limit/i.test(`${failure.message ?? ""} ${failure.responseBody ?? ""}`);
}

export type SearchKind = "tracks" | "artists" | "albums" | "playlists";

const API_TYPE: Record<SearchKind, string> = {
  tracks: "track",
  artists: "artist",
  albums: "album",
  playlists: "playlist",
};


const tracksOf = (raw: unknown, offset = 0): Page<Track> =>
  pageOf(raw, (entry) => toTrack(entry), offset);

/** A page of a library or detail collection, with where the next one starts. */
const collection = <T>(
  body: unknown,
  map: (entry: unknown) => T | null,
  offset: number,
): CollectionPage<T> => offsetPage(body, pageOf(body, map).items, offset, PAGE_SIZE);

export function createCatalog(api: Api) {
  /**
   * Ask a paged endpoint, and if it says the limit is invalid, ask once more with the smallest
   * limit it will take and remember that for the session. Nobody should ever see Spotify's
   * error text in the app because a page size changed under us.
   */
  const paged = async (
    endpoint: keyof typeof PAGE_LIMITS,
    build: (limit: number, offset: number) => string,
    offset: number,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const configured = PAGE_LIMITS[endpoint];
    const limit = smallerLimits.get(endpoint) ?? configured.limit;
    try {
      return await api.get(build(limit, offset), signal);
    } catch (error) {
      if (!isInvalidLimit(error) || limit <= configured.minimum) throw error;
      smallerLimits.set(endpoint, configured.minimum);
      return await api.get(build(configured.minimum, offset), signal);
    }
  };

  const search = async (
    kind: SearchKind,
    term: string,
    offset = 0,

    signal?: AbortSignal,
  ): Promise<unknown> => {
    const trimmed = term.trim();
    if (!trimmed) return { items: [], total: 0, offset };
    const body = (await api.get(
      `/search${query({
        q: trimmed,
        type: API_TYPE[kind],
        limit: SEARCH_PAGE_SIZE,
        offset,
      })}`,
      signal,
    )) as Record<string, unknown> | null;
    return body?.[kind] ?? null;
  };


  return {
    searchTracks: async (term: string, offset = 0, signal?: AbortSignal) =>
      tracksOf(await search("tracks", term, offset, signal), offset),
    searchArtists: async (term: string, offset = 0, signal?: AbortSignal) =>
      pageOf(await search("artists", term, offset, signal), toArtist, offset),
    searchAlbums: async (term: string, offset = 0, signal?: AbortSignal) =>
      pageOf(await search("albums", term, offset, signal), toAlbum, offset),
    searchPlaylists: async (term: string, offset = 0, signal?: AbortSignal) =>
      pageOf(await search("playlists", term, offset, signal), toPlaylist, offset),

    album: async (id: string, signal?: AbortSignal): Promise<Album | null> =>
      toAlbum(await api.get(`/albums/${id}`, signal)),
    albumTracks: async (id: string, offset = 0, signal?: AbortSignal) =>
      collection(
        await paged("/albums/tracks", (limit, at) => `/albums/${id}/tracks${query({ limit, offset: at })}`, offset, signal),
        (entry) => toTrack(entry),

        offset,
      ),

    artist: async (id: string, signal?: AbortSignal): Promise<Artist | null> =>
      toArtist(await api.get(`/artists/${id}`, signal)),
    artistAlbums: async (id: string, offset = 0, signal?: AbortSignal) =>
      collection(
        await paged(
          "/artists/albums",
          (limit, at) => `/artists/${id}/albums${query({ include_groups: "album,single", limit, offset: at })}`,
          offset,
          signal,
        ),
        toAlbum,
        offset,
      ),

    playlist: async (id: string, signal?: AbortSignal): Promise<Playlist | null> =>

      toPlaylist(await api.get(`/playlists/${id}`, signal)),

    /**
     * `GET /playlists/{id}/tracks` was removed in Spotify's February 2026 update
     * and replaced by `GET /playlists/{id}/items`, so there is nothing to fall
     * back to.
     */
    playlistTracks: async (id: string, offset = 0, signal?: AbortSignal) =>
      collection(
        await paged("/playlists/items", (limit, at) => `/playlists/${id}/items${query({ limit, offset: at })}`, offset, signal),
        (entry) => toTrack(unwrapEntry(entry)),
        offset,
      ),

    savedAlbums: async (offset = 0, signal?: AbortSignal) =>
      collection(

        await paged("/me/albums", (limit, at) => `/me/albums${query({ limit, offset: at })}`, offset, signal),
        toSavedAlbum,
        offset,
      ),

    playlists: async (offset = 0, signal?: AbortSignal) =>
      collection(
        await paged("/me/playlists", (limit, at) => `/me/playlists${query({ limit, offset: at })}`, offset, signal),
        toPlaylist,
        offset,
      ),


    /** This endpoint has no offset. It continues from the `after` cursor. */
    followedArtists: async (after?: string, signal?: AbortSignal) => {
      const body = (await api.get(
        `/me/following${query({ type: "artist", limit: PAGE_SIZE, after })}`,
        signal,
      )) as { artists?: unknown } | null;
      const artists = readPaged(body?.artists);
      return cursorPage(artists, pageOf(artists, toArtist).items);
    },

    likedTracks: async (offset = 0, signal?: AbortSignal) =>
      collection(
        await paged("/me/tracks", (limit, at) => `/me/tracks${query({ limit, offset: at })}`, offset, signal),
        (entry) =>
          toTrack(

            entry && typeof entry === "object" && "track" in entry
              ? (entry as { track: unknown }).track
              : entry,
          ),
        offset,
      ),

    topTracks: async (offset = 0, signal?: AbortSignal): Promise<Page<Track>> =>
      tracksOf(
        await api.get(`/me/top/tracks${query({ limit: PAGE_SIZE, offset })}`, signal),
        offset,
      ),

    recentlyPlayed: async (signal?: AbortSignal): Promise<Page<Track>> =>
      pageOf(
        await api.get(`/me/player/recently-played${query({ limit: 20 })}`, signal),

        (entry) =>
          toTrack(
            entry && typeof entry === "object" && "track" in entry
              ? (entry as { track: unknown }).track
              : entry,
          ),
      ),

    // The only writes here. They live in library.ts, and the interface reaches them
    // through this module so that no component builds a Spotify URL.
    saveTrack: (id: string, signal?: AbortSignal) => saveTrack(api, id, signal),
    unsaveTrack: (id: string, signal?: AbortSignal) => unsaveTrack(api, id, signal),
    savedTracks: (ids: string[], signal?: AbortSignal) => savedIn(api, ids, signal),
  };
}

export type Catalog = ReturnType<typeof createCatalog>;
