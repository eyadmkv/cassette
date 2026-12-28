/**
 * The Tauri bridge, answered in the browser. Everything the screens read comes from here so a
 * screenshot can be taken without a window, and nothing else about the app is replaced.
 */

// A stored client id, so the app screen lands on Now playing instead of the setup screen: the
// setup screen is the one state that proves nothing about the deck.
try {
  localStorage.setItem("cassette.spotify.clientId", "0123456789abcdef0123456789abcdef");
} catch {
  /* no storage: the screen falls back to setup, which is what the app would do too */
}

export type LyricsProvider = "LRCLIB" | "lrc.red" | "BiniLyrics" | "LyricsPlus" | "Unison" | "BetterLyrics" | "BetterLyrics Portato";

export type LyricsProviderResult = {
  source: string;
  sourceHref: string;
  format: string;
  lyrics: string;
  title?: string | null;
  artist?: string | null;
  durationSeconds?: number | null;
  isrc?: string | null;
  submitterName?: string | null;
  submitterHref?: string | null;
  videoId?: string | null;
};

/** Which answer the lyrics fetch gives: a timed lyric, nothing, or a failure. */
let lyricsMode: "synced" | "plain" | "none" | "error" = "synced";
export function setLyricsMode(mode: "synced" | "plain" | "none" | "error") {
  lyricsMode = mode;
}

import { SHOT_LYRICS, shotTrack } from "./shot-tracks";

const PROBE_LINES = [
  "I woke up in a house that was not mine",
  "Counting all the doors along the hallway",
  "Every window open to the rain",
  "And nobody here to tell me it is fine",
  "So I keep the engine running in the drive",
  "Listening to the radio go quiet",
  "There is a version of me that never left",
  "Standing in the kitchen with the lights on",
];

/** The sheet the record that is playing would have: the probe's, or the shot track's own. */
const SYNCED = (() => {
  const wanted = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("track");
  const lines = (wanted && SHOT_LYRICS[wanted]) || PROBE_LINES;
  return lines.map((line, index) => `[00:${String(index * 4).padStart(2, "0")}.00]${line}`).join("\n");
})();

/**
 * The metadata the provider claims. It has to be the record that is actually playing: the app
 * throws away a sheet whose title, artist and length do not match the track, and a shot whose
 * lyrics were discarded prints a label with no sung line on it.
 */
const metadata = (() => {
  const shot = shotTrack();
  return shot
    ? { title: shot.title, artist: shot.artist, durationSeconds: Math.round(shot.durationMs / 1000) }
    : { title: "Kicking around on a piece of ground in your hometown", artist: "Probe artist with a name long enough to reach the edge of the label", durationSeconds: 240 };
})();

export async function fetchLyricsProvider(): Promise<LyricsProviderResult | null> {
  if (lyricsMode === "error") throw new Error("provider unreachable");
  if (lyricsMode === "none") return null;
  // Words with no timing at all: the case that used to look like a broken sheet.
  if (lyricsMode === "plain") {
    return {
      source: "LRCLIB",
      sourceHref: "https://lrclib.net/",
      format: "plain",
      lyrics: SYNCED.replace(/^\[[^\]]+\]/gm, ""),
      ...metadata,
      isrc: null,
    };
  }
  return {
    source: "LRCLIB",
    sourceHref: "https://lrclib.net/",
    format: "lrc",
    lyrics: SYNCED,
    ...metadata,
    isrc: null,
  };
}

// Playback: a snapshot that says the player is ready and playing a track.
const track = {
  id: "spotify:track:probe",
  title: "Probe track",
  artist: "Probe artist",
  album: "Probe album",
  albumId: "spotify:album:probe",
  durationMs: 240_000,
};

export const soloistState = {
  connection: "ready",
  endpointValidated: true,
  playing: true,
  track,
  positionMs: 42_000,
  positionTimestampMs: Date.now(),
  positionSpeed: 1,
  durationMs: 240_000,
  volume: 0.7,
  shuffle: false,
  repeat: "off",
  activeDevice: { id: "probe", name: "Cassette", isActive: true },
};

export async function soloistGetState() {
  return soloistState;
}
export async function soloistStart() {
  return soloistState;
}
export async function soloistStop() {
  return soloistState;
}
export async function soloistSend() {
  return soloistState;
}
export async function onSoloistState() {
  return () => undefined;
}
export async function probeTarget() {
  return null;
}
export async function probeResult() {
  return undefined;
}
export async function openExternal() {
  return undefined;
}
export async function setDiscordPresence() {
  return undefined;
}
export async function clearDiscordPresence() {
  return undefined;
}
export async function isTauri() {
  return false;
}
