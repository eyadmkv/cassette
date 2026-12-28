/**
 * Where the app was when it closed: the page, the track, and how far into it.
 *
 * The rules this file keeps:
 *  - Nothing here starts playback. A restored track is only put on the deck to be
 *    looked at; starting it is still a key the person presses.
 *  - A saved track is worthless without a session, so the caller restores one only
 *    once Spotify is connected, and clears it when the session goes.
 *  - It has its own switch. The shelf's "remember shelf position" is about scrolling
 *    and says nothing about what the app opens on.
 *  - Saving asks the switch first, so a write that races the switch being turned off
 *    cannot put a stale tape back.
 *  - Anything unreadable counts as nothing saved. A corrupt entry must never stop
 *    the app from opening.
 */
import type { Route } from "../App";
import type { Track } from "./playback";

export type ResumeState = {
  route: Route;
  track: Track | null;
  /** How far into `track` the deck was, in milliseconds. */
  positionMs: number;
  savedAt: number;
};

const STORAGE_KEY = "cassette.resume";
const ENABLED_KEY = "cassette.resume.enabled";

/** Older than this and the tape has left the deck for good. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** On unless it was turned off: picking up where you left off is the expected default. */
export function readResumeEnabled(storage = safeStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(ENABLED_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeResumeEnabled(on: boolean, storage = safeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(ENABLED_KEY, on ? "on" : "off");
  } catch {
    // A blocked storage costs the preference, not the session.
  }
}

function readRoute(value: unknown): Route | null {
  if (!value || typeof value !== "object") return null;
  const name = (value as { name?: unknown }).name;
  switch (name) {
    case "album":
    case "artist":
    case "playlist": {
      const id = (value as { id?: unknown }).id;
      // A detail page with no id is a page that cannot open, so it is not remembered.
      return typeof id === "string" && id.trim() ? { name, id } : null;
    }
    case "now":
    case "explore":
    case "search":
    case "library":
    case "settings":
      return { name };
    default:
      return null;
  }
}

function readTrack(value: unknown): Track | null {
  if (!value || typeof value !== "object") return null;
  const saved = value as Record<string, unknown>;
  if (typeof saved.id !== "string" || !saved.id) return null;
  if (typeof saved.title !== "string" || typeof saved.artist !== "string") return null;
  if (typeof saved.durationMs !== "number" || !Number.isFinite(saved.durationMs)) return null;
  return {
    id: saved.id,
    title: saved.title,
    artist: saved.artist,
    album: typeof saved.album === "string" ? saved.album : "",
    durationMs: saved.durationMs,
    ...(typeof saved.primaryArtist === "string" ? { primaryArtist: saved.primaryArtist } : {}),
    ...(typeof saved.albumId === "string" ? { albumId: saved.albumId } : {}),
    ...(typeof saved.discNumber === "number" && Number.isFinite(saved.discNumber)
      ? { discNumber: saved.discNumber }
      : {}),
    ...(typeof saved.artworkUrl === "string" ? { artworkUrl: saved.artworkUrl } : {}),
    ...(typeof saved.spotifyUrl === "string" ? { spotifyUrl: saved.spotifyUrl } : {}),
    ...(typeof saved.isrc === "string" ? { isrc: saved.isrc } : {}),
    ...(typeof saved.popularity === "number" && Number.isFinite(saved.popularity)
      ? { popularity: saved.popularity }
      : {}),
  };
}

export function readResume(now = Date.now(), storage = safeStorage()): ResumeState | null {
  if (!storage) return null;
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return null;
    const saved = value as Record<string, unknown>;
    const route = readRoute(saved.route);
    if (!route) return null;
    const savedAt = typeof saved.savedAt === "number" && Number.isFinite(saved.savedAt) ? saved.savedAt : 0;
    if (!savedAt || now - savedAt > MAX_AGE_MS) return null;
    const track = readTrack(saved.track);
    const positionMs =
      track && typeof saved.positionMs === "number" && Number.isFinite(saved.positionMs) && saved.positionMs > 0
        ? Math.min(saved.positionMs, track.durationMs)
        : 0;
    return { route, track, positionMs, savedAt };
  } catch {
    return null;
  }
}

/** Private on purpose: every write goes through saveResume, so the switch cannot be stepped
 *  around by calling this one. */
function writeResume(state: ResumeState, storage = safeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // A full or blocked storage costs the resume, not the session.
  }
}

/**
 * Save only while the switch is on. A cleanup that runs just after the switch was
 * turned off would otherwise write the entry straight back, and turning the switch
 * on again would restore a tape from the moment it was switched off.
 */
export function saveResume(state: ResumeState, storage = safeStorage()): boolean {
  if (!readResumeEnabled(storage)) return false;
  writeResume(state, storage);
  return true;
}

export function clearResume(storage = safeStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do: the entry expires on its own.
  }
}
