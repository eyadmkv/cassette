/**
 * Everything that reads Spotify content. Components never build a URL: they ask
 * this module for a typed page, so a payload change is handled in one place.
 */
import { query, type Api } from "./api";
import { cursorPage, offsetPage, readPaged, type CollectionPage } from "../collection";
import {
  pageOf,
  toAlbum,
  toArtist,
  toPlaylist,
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
        await api.get(`/albums/${id}/tracks${query({ limit: PAGE_SIZE, offset })}`, signal),
        (entry) => toTrack(entry),

        offset,
      ),

    artist: async (id: string, signal?: AbortSignal): Promise<Artist | null> =>
      toArtist(await api.get(`/artists/${id}`, signal)),
    artistAlbums: async (id: string, offset = 0, signal?: AbortSignal) =>
      collection(
        await api.get(
          `/artists/${id}/albums${query({ include_groups: "album,single", limit: PAGE_SIZE, offset })}`,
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
        await api.get(`/playlists/${id}/items${query({ limit: PAGE_SIZE, offset })}`, signal),
        (entry) => toTrack(unwrapEntry(entry)),
        offset,
      ),

    savedAlbums: async (offset = 0, signal?: AbortSignal) =>
      collection(

        await api.get(`/me/albums${query({ limit: PAGE_SIZE, offset })}`, signal),
        (entry) =>
          toAlbum(
            entry && typeof entry === "object" && "album" in entry
              ? (entry as { album: unknown }).album
              : entry,
          ),
        offset,
      ),

    playlists: async (offset = 0, signal?: AbortSignal) =>
      collection(
        await api.get(`/me/playlists${query({ limit: PAGE_SIZE, offset })}`, signal),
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
        await api.get(`/me/tracks${query({ limit: PAGE_SIZE, offset })}`, signal),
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
  };
}

export type Catalog = ReturnType<typeof createCatalog>;
