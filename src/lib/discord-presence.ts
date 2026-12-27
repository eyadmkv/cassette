import type { PlaybackSnapshot } from "./playback";
import { discordPresenceSet } from "./native";

export type DiscordSettings = { enabled: boolean };

/** Off until someone turns it on: what a person listens to is theirs to share. */
export const DEFAULT_DISCORD_SETTINGS: DiscordSettings = { enabled: false };

const STORAGE_KEY = "cassette.discordPresence";

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readDiscordSettings(storage = safeStorage()): DiscordSettings {
  if (!storage) return { ...DEFAULT_DISCORD_SETTINGS };
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return { ...DEFAULT_DISCORD_SETTINGS };
    return { enabled: (value as Record<string, unknown>).enabled === true };
  } catch {
    return { ...DEFAULT_DISCORD_SETTINGS };
  }
}

export function writeDiscordSettings(settings: DiscordSettings, storage = safeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // A full or unavailable store is not worth failing a preference over.
  }
}

/**
 * What Discord should show, or null when nothing should be showing.
 *
 * The cover is the URL Spotify already gave us; nothing is downloaded or
 * rehosted. The progress bar comes from the position and duration in the
 * snapshot, expressed as a start and end time so Discord can run it itself.
 */
export function activityFor(
  snapshot: PlaybackSnapshot,
  now = Date.now(),
): Record<string, unknown> | null {
  const track = snapshot.track;
  if (!track || !snapshot.playing) return null;

  const position = Math.max(0, snapshot.positionMs);
  const duration = snapshot.durationMs || track.durationMs || 0;
  const start = Math.floor((now - position) / 1000);
  const timestamps =
    duration > 0 ? { start, end: start + Math.round(duration / 1000) } : { start };

  return {
    details: track.title,
    state: track.artist,
    timestamps,
    assets: {
      ...(track.artworkUrl ? { large_image: track.artworkUrl } : {}),
      large_text: track.album || track.title,
      // The badge is the app's own small image asset. Discord leaves out an
      // asset key it does not recognise, so an app without it still shows the
      // presence, just without the badge.
      small_image: "small",
      small_text: "Cassette",
    },
  };
}

/** What has to change before another update is worth sending. */
export function presenceSignature(snapshot: PlaybackSnapshot): string {
  const track = snapshot.track;
  if (!track || !snapshot.playing) return "nothing";
  return [track.id, track.title, track.artist, track.album, track.artworkUrl ?? ""].join("|");
}

export function createDiscordPresence(send: (activity: Record<string, unknown> | null) => Promise<void> = discordPresenceSet) {
  let enabled = false;
  let last: string | null = null;

  const push = (activity: Record<string, unknown> | null) => {
    // Discord is optional at every step, so a failed send is not worth a word.
    void send(activity).catch(() => undefined);
  };

  return {
    setEnabled(on: boolean) {
      enabled = on;
      last = null;
      if (!on) push(null);
    },

    sync(snapshot: PlaybackSnapshot) {
      if (!enabled) return;
      const signature = presenceSignature(snapshot);
      if (signature === last) return;
      last = signature;
      push(activityFor(snapshot));
    },
  };
}
