/**
 * The local-library commands, answered from fixtures.
 *
 * A browser build has no window to call into, so the real client answers null and the Settings
 * panel would photograph as "No folder yet" — one true state out of four, and a misleading one to
 * put on a page. This replaces the module in the screenshot harness only.
 */
import type { AlbumPage, LocalStatus, LocalTrack, ScanReport } from "../../src/lib/local/types";

const FOLDER = "D:\\Music\\Kitchen 2019";

const skipped: ScanError[] = [
  { path: "D:\\Music\\Kitchen 2019\\03 - tape hiss.wma", message: "unreadable format" },
  { path: "D:\\Music\\Kitchen 2019\\07 - take two (protected).m4p", message: "protected" },
  { path: "D:\\Music\\Kitchen 2019\\11 - damaged.flac", message: "damaged" },
];

const report: ScanReport = {
  folder: FOLDER,
  tracks: [],
  added: 312,
  changed: 0,
  removed: 0,
  read: 312,
  reused: 0,
  unreadable: skipped,
};

const status: LocalStatus = {
  folder: FOLDER,
  present: true,
  tracks: 312,
  albums: 41,
  scannedAt: Math.floor(Date.parse("2026-12-28T22:41:00Z") / 1000),
  report,
  formats: ["mp3", "m4a", "flac", "ogg", "opus", "wav"],
};

export async function readStatus(): Promise<LocalStatus> {
  return status;
}

export async function pickFolder(): Promise<string | null> {
  return null;
}

export async function scanFolder(): Promise<ScanReport | null> {
  return report;
}

export async function readAlbums(offset = 0): Promise<AlbumPage> {
  return { albums: [], total: 0, offset, next: null };
}

export async function readAlbumTracks(): Promise<LocalTrack[]> {
  return [];
}

export async function albumArtwork(): Promise<string | null> {
  return null;
}

export async function forgetFolder(): Promise<void> {
  return undefined;
}

type ScanError = { path: string; message: string };
