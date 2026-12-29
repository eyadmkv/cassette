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

const album = {
  albumKey: "recorded at home\u001fkitchen 2019",
  album: "Kitchen 2019",
  albumArtist: "Recorded at home",
  artwork: "./fixtures/cover-7.jpg",
  tracks: 3,
};

const albumTracks: LocalTrack[] = [
  {
    id: "D:\\Music\\Kitchen 2019\\01 - first take.flac",
    path: "D:\\Music\\Kitchen 2019\\01 - first take.flac",
    title: "First take",
    artist: "Eyad",
    albumArtist: "Recorded at home",
    album: "Kitchen 2019",
    albumKey: album.albumKey,
    trackNumber: 1,
    durationMs: 214_000,
    artwork: "./fixtures/cover-7.jpg",
    guessed: [],
  },
  {
    id: "D:\\Music\\Kitchen 2019\\02 - the long one.mp3",
    path: "D:\\Music\\Kitchen 2019\\02 - the long one.mp3",
    title: "The long one",
    artist: "Eyad",
    albumArtist: "Recorded at home",
    album: "Kitchen 2019",
    albumKey: album.albumKey,
    trackNumber: 2,
    durationMs: 371_000,
    guessed: [],
  },
  {
    id: "D:\\Music\\Kitchen 2019\\03 - tape hiss.wma",
    path: "D:\\Music\\Kitchen 2019\\03 - tape hiss.wma",
    title: "Tape hiss",
    artist: "Eyad",
    albumArtist: "Recorded at home",
    album: "Kitchen 2019",
    albumKey: album.albumKey,
    trackNumber: 3,
    durationMs: 96_000,
    guessed: [],
  },
];

export async function readAlbums(offset = 0): Promise<AlbumPage> {
  return { albums: offset === 0 ? [album] : [], total: 1, offset, next: null };
}

export async function readAlbumTracks(): Promise<LocalTrack[]> {
  return albumTracks;
}

/**
 * The words beside the first take: a real .lrc, one line every few seconds, so the still shows a
 * sheet with lines in it rather than an empty one that looks like a bug.
 */
const FIRST_TAKE_LRC = [
  "[00:12.00] the kettle",
  "[00:19.50] the tape is already turning",
  "[00:27.00] somebody laughs in the next room",
  "[00:34.20] and the room keeps it",
  "[00:41.00] first take, no one counting",
  "[00:48.50] the door, the rain, the hum",
  "[00:56.00] we kept all of it",
  "[01:03.00] every wrong note and all",
].join("\n");

export async function readLyrics(): Promise<string | null> {
  return FIRST_TAKE_LRC;
}

export async function albumArtwork(): Promise<string | null> {
  return null;
}

export async function forgetFolder(): Promise<void> {
  return undefined;
}

type ScanError = { path: string; message: string };
