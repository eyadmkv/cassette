/**
 * The thin layer between the interface and the Rust commands. Nothing here decides anything: it
 * calls, and it answers null or an empty page when there is no window to call into, so the rest of
 * the app can be imported and tested in a browser build.
 */
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../native";
import type { AlbumPage, LocalStatus, LocalTrack, ScanReport } from "./types";

/** The folder that is set and what the last scan found, read without scanning. */
export async function readStatus(): Promise<LocalStatus> {
  if (!isTauri()) return { folder: null, present: false, tracks: 0, albums: 0, formats: [] };
  return invoke<LocalStatus>("local_status");
}

/** Ask for a folder and remember it. Null when the person closed the dialog. */
export async function pickFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("local_pick_folder");
}

/** Scan the chosen folder. Throws the command's message when there is nothing to scan. */
export async function scanFolder(): Promise<ScanReport | null> {
  if (!isTauri()) return null;
  return invoke<ScanReport>("local_scan");
}

/** One page of albums, in album order. The album view and the crate ask for albums. */
export async function readAlbums(offset = 0, limit = 100): Promise<AlbumPage> {
  if (!isTauri()) return { albums: [], total: 0, offset, next: null };
  return invoke<AlbumPage>("local_albums", { offset, limit });
}

/** One album's tracks, in playing order. Not paged: an album is one thing to open. */
export async function readAlbumTracks(albumKey: string): Promise<LocalTrack[]> {
  if (!isTauri()) return [];
  return invoke<LocalTrack[]>("local_tracks", { albumKey });
}

/** The words beside a track, when the scan found a file beside it. Null when there is none. */
export async function readLyrics(path: string): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("local_lyrics", { path });
}

/** The cached cover for an album key, if the scan pulled one out. */
export async function albumArtwork(albumKey: string): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("local_artwork", { albumKey });
}

/** Forget the folder, the index and the cached covers. */
export async function forgetFolder(): Promise<void> {
  if (!isTauri()) return;
  await invoke("local_forget");
}
