/**
 * The only writes Cassette makes to a Spotify account: saving a song to Liked
 * songs, and taking one back.
 *
 * Reading lives in catalog.ts. These calls are here rather than there so that the
 * one place which can change somebody's library is findable by name, and so the
 * path is written once.
 */
import { query, type Api } from "./api";

export const SAVED_TRACKS_PATH = "/me/tracks";

/** Spotify takes up to 50 ids per call, comma separated. */
export const MAX_IDS = 50;

/** Save one song. */
export async function saveTrack(api: Api, id: string, signal?: AbortSignal): Promise<void> {
  if (!id) throw new Error("A song needs an id before it can be saved.");
  await api.put(`${SAVED_TRACKS_PATH}${query({ ids: id })}`, undefined, signal);
}

/** Take one song back out of Liked songs. */
export async function unsaveTrack(api: Api, id: string, signal?: AbortSignal): Promise<void> {
  if (!id) throw new Error("A song needs an id before it can be removed.");
  await api.delete(`${SAVED_TRACKS_PATH}${query({ ids: id })}`, signal);
}

/**
 * Which of these songs are saved. Spotify answers with one boolean per id, in the
 * order asked, and refuses more than fifty.
 */
export async function savedIn(api: Api, ids: string[], signal?: AbortSignal): Promise<boolean[]> {
  const asked = ids.filter(Boolean).slice(0, MAX_IDS);
  if (!asked.length) return [];
  const body = await api.get(`${SAVED_TRACKS_PATH}/contains${query({ ids: asked.join(",") })}`, signal);
  const flags = Array.isArray(body) ? body : [];
  return asked.map((_, index) => flags[index] === true);
}
