import { describe, expect, it } from "vitest";
import {
  activityFor,
  createDiscordPresence,
  DEFAULT_DISCORD_SETTINGS,
  presenceSignature,
  readDiscordSettings,
  writeDiscordSettings,
} from "./discord-presence";
import { emptySnapshot, type PlaybackSnapshot } from "./playback";

function playing(overrides: Partial<PlaybackSnapshot> = {}): PlaybackSnapshot {
  return {
    ...emptySnapshot,
    connection: "ready",
    playing: true,
    positionMs: 30_000,
    durationMs: 180_000,
    track: {
      id: "spotify:track:1",
      title: "Window Seat",
      artist: "The Paper Lanterns",
      album: "Night Buses",
      artworkUrl: "https://i.scdn.co/image/cover",
      durationMs: 180_000,
    },
    ...overrides,
  };
}

describe("discord presence", () => {
  it("is off until someone turns it on", () => {
    expect(DEFAULT_DISCORD_SETTINGS.enabled).toBe(false);
    expect(readDiscordSettings(undefined)).toEqual({ enabled: false });
  });

  it("remembers the choice", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    } as unknown as Storage;

    writeDiscordSettings({ enabled: true }, storage);

    expect(readDiscordSettings(storage)).toEqual({ enabled: true });
  });

  it("shows the track, the artist, the cover and a running bar", () => {
    const activity = activityFor(playing(), 1_000_000);

    expect(activity).toMatchObject({
      details: "Window Seat",
      state: "The Paper Lanterns",
      assets: {
        large_image: "https://i.scdn.co/image/cover",
        large_text: "Night Buses",
        small_image: "small",
        small_text: "Cassette",
      },
    });
    expect(activity?.timestamps).toEqual({ start: 970, end: 1150 });
  });

  it("shows nothing while paused or stopped", () => {
    expect(activityFor(playing({ playing: false }))).toBeNull();
    expect(activityFor({ ...emptySnapshot })).toBeNull();
  });

  it("notices a track change and ignores the position ticking on", () => {
    const first = presenceSignature(playing());
    const later = presenceSignature(playing({ positionMs: 45_000 }));
    const next = presenceSignature(
      playing({
        track: { ...playing().track!, id: "spotify:track:2", title: "Second" },
      }),
    );

    expect(later).toBe(first);
    expect(next).not.toBe(first);
  });

  it("sends nothing until it is enabled", async () => {
    const sent: unknown[] = [];
    const presence = createDiscordPresence(async (activity) => {
      sent.push(activity);
    });

    presence.sync(playing());

    expect(sent).toHaveLength(0);
  });

  it("sends once per track rather than once per snapshot", async () => {
    const sent: unknown[] = [];
    const presence = createDiscordPresence(async (activity) => {
      sent.push(activity);
    });
    presence.setEnabled(true);

    presence.sync(playing({ positionMs: 1_000 }));
    presence.sync(playing({ positionMs: 2_000 }));
    presence.sync(playing({ playing: false }));

    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ details: "Window Seat" });
    expect(sent[1]).toBeNull();
  });

  it("clears Discord when it is turned off", async () => {
    const sent: unknown[] = [];
    const presence = createDiscordPresence(async (activity) => {
      sent.push(activity);
    });
    presence.setEnabled(true);
    presence.sync(playing());

    presence.setEnabled(false);

    expect(sent[sent.length - 1]).toBeNull();
  });
});
