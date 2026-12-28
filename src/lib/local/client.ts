/**
 * The thin layer between the interface and the Rust commands. Nothing here decides anything: it
 * calls, and it answers null or an empty page when there is no window to call into, so the rest of
 * the app can be imported and tested in a browser build.
 */
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../native";
import type { ScanReport, TrackPage } from "./types";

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

/** One page of the index, in index order. */
export async function readTracks(offset = 0, limit = 100): Promise<TrackPage> {
  if (!isTauri()) return { tracks: [], total: 0, offset };
  return invoke<TrackPage>("local_tracks", { offset, limit });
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
