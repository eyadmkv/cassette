import { describe, expect, it } from "vitest";
import { syncMediaSession, type MediaSessionHost } from "./media-session";
import { emptySnapshot, type PlaybackSnapshot } from "./playback";

function host() {
  const created: Record<string, unknown>[] = [];
  class Metadata {
    constructor(init: Record<string, unknown>) {
      created.push(init);
    }
  }
  const target: MediaSessionHost = {
    mediaSession: { metadata: "untouched", playbackState: "none" },
    MediaMetadata: Metadata as unknown as MediaSessionHost["MediaMetadata"],
  };
  return { target, created };
}

function snapshotWithTrack(overrides: Partial<PlaybackSnapshot> = {}): PlaybackSnapshot {
  return {
    ...emptySnapshot,
    connection: "ready",
    playing: true,
    track: {
      id: "spotify:track:1",
      title: "Window Seat",
      artist: "The Paper Lanterns",
      album: "Night Buses",
      artworkUrl: "https://example.com/cover.jpg",
      durationMs: 180_000,
    },
    ...overrides,
  };
}

describe("syncMediaSession", () => {
  it("names the track rather than the app", () => {
    const { target, created } = host();

    syncMediaSession(snapshotWithTrack(), target);

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      title: "Window Seat",
      artist: "The Paper Lanterns",
      album: "Night Buses",
      artwork: [{ src: "https://example.com/cover.jpg" }],
    });
    expect(target.mediaSession?.playbackState).toBe("playing");
  });

  it("shows a paused track as paused rather than playing", () => {
    const { target } = host();

    syncMediaSession(snapshotWithTrack({ playing: false }), target);

    expect(target.mediaSession?.playbackState).toBe("paused");
  });

  it("clears the controls when nothing is playing", () => {
    const { target, created } = host();

    syncMediaSession({ ...emptySnapshot }, target);

    expect(created).toHaveLength(0);
    expect(target.mediaSession?.metadata).toBeNull();
    expect(target.mediaSession?.playbackState).toBe("none");
  });

  it("says nothing when the environment has no media session", () => {
    expect(() => syncMediaSession(snapshotWithTrack(), {})).not.toThrow();
  });

  it("falls back to the app mark when a track has no cover", () => {
    const { target, created } = host();
    const snapshot = snapshotWithTrack();
    snapshot.track = { ...snapshot.track!, artworkUrl: undefined };

    syncMediaSession(snapshot, target);

    const artwork = created[0].artwork as { src: string }[];
    expect(artwork).toHaveLength(1);
    expect(artwork[0].src).not.toBe("");
  });

  it("replaces the cover when the track changes rather than keeping the old one", () => {
    const { target, created } = host();
    syncMediaSession(snapshotWithTrack(), target);
    const next = snapshotWithTrack();
    next.track = { ...next.track!, id: "spotify:track:2", artworkUrl: "https://example.com/two.jpg" };

    syncMediaSession(next, target);

    expect(created).toHaveLength(2);
    expect(created[1]).toMatchObject({ artwork: [{ src: "https://example.com/two.jpg" }] });
  });
});
