import { describe, expect, it } from "vitest";
import { anchorFor, apiRepeat, fillTrackFields, mapSdkState, orderFrom } from "./provider";
import type { SdkState } from "./player";

const state = (patch: Partial<SdkState> = {}): SdkState => ({
  paused: false,
  position: 30_000,
  duration: 200_000,
  ...patch,
});

describe("SDK state mapping", () => {
  it("reports playing only when the SDK says it is playing", () => {
    expect(mapSdkState(state()).playing).toBe(true);
    expect(mapSdkState(state({ paused: true })).playing).toBe(false);
    expect(mapSdkState(null)).toEqual({ playing: false });
  });

  it("maps Spotify's repeat modes", () => {
    expect(mapSdkState(state({ repeat_mode: 0 })).repeat).toBe("off");
    expect(mapSdkState(state({ repeat_mode: 1 })).repeat).toBe("all");
    expect(mapSdkState(state({ repeat_mode: 2 })).repeat).toBe("one");
    expect(mapSdkState(state({ repeat_mode: 9 })).repeat).toBe("off");
  });

  it("reads the current track, its largest artwork and its duration", () => {
    const mapped = mapSdkState(
      state({
        track_window: {
          current_track: {
            uri: "spotify:track:1",
            name: "Window Seat",
            duration_ms: 180_000,
            artists: [{ name: "The Paper Lanterns" }],
            album: {
              name: "Night Buses",
              uri: "spotify:album:1",
              images: [{ url: "small", width: 64 }, { url: "large", width: 640 }],
            },
          },
        },
      }),
    );
    expect(mapped.track).toMatchObject({
      id: "spotify:track:1",
      title: "Window Seat",
      artist: "The Paper Lanterns",
      album: "Night Buses",
      albumId: "spotify:album:1",
      artworkUrl: "large",
      durationMs: 180_000,
    });
    expect(mapped.positionMs).toBe(30_000);
  });

  it("takes the track's duration from the state when the SDK's track object has none", () => {
    // The Web Playback SDK's current_track carries no duration_ms; only the state does. A track
    // that reported zero seconds lost its timed lyrics to the duration check downstream.
    const mapped = mapSdkState(
      state({
        duration: 118_000,
        track_window: {
          current_track: {
            uri: "spotify:track:blood",
            name: "BLOOD.",
            artists: [{ name: "Kendrick Lamar" }],
            album: { name: "DAMN.", uri: "spotify:album:damn", images: [] },
          },
        },
      }),
    );
    expect(mapped.track?.durationMs).toBe(118_000);
  });

  it("has no track before playback starts", () => {
    expect(mapSdkState(state({ track_window: {} })).track).toBeNull();
  });
});

describe("play list ordering", () => {
  const uris = ["a", "b", "c", "d"];

  it("starts the list at the chosen track and keeps the rest in order", () => {
    expect(orderFrom(uris, "c")).toEqual(["c", "d", "a", "b"]);
  });

  it("leaves the order alone when the start track is already first", () => {
    expect(orderFrom(uris, "a")).toEqual(uris);
  });

  it("leaves the order alone when the start track is not in the list", () => {
    expect(orderFrom(uris, "zzz")).toEqual(uris);
    expect(orderFrom(uris)).toEqual(uris);
  });

  it("does not mutate the caller's array", () => {
    const source = [...uris];
    orderFrom(source, "b");
    expect(source).toEqual(uris);
  });
});

describe("completing a track the player cannot describe", () => {
  const thin = {
    id: "spotify:track:1",
    title: "Window Seat",
    artist: "The Paper Lanterns",
    album: "Night Buses",
    durationMs: 200_000,
  };
  const described = {
    ...thin,
    albumId: "spotify:album:1",
    discNumber: 2,
    isrc: "GBAYE0000001",
    popularity: 55,
    spotifyUrl: "https://open.spotify.com/track/1",
  };

  it("takes the fields the player never carries", () => {
    expect(fillTrackFields(thin, described)).toMatchObject({
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/1",
      albumId: "spotify:album:1",
    });
  });

  it("keeps what the player did report", () => {
    expect(fillTrackFields(described, thin)).toEqual(described);
  });

  it("does not borrow another track's fields", () => {
    const other = { ...described, id: "spotify:track:2" };
    expect(fillTrackFields(thin, other)).toBe(thin);
  });

  it("leaves a track alone when the API has not described one", () => {
    expect(fillTrackFields(thin, null)).toBe(thin);
    expect(fillTrackFields(null, described)).toBeNull();
  });
});

describe("repeat mode names", () => {
  it("translates the interface's names into the ones Spotify accepts", () => {
    // Sending "all" or "one" asks for a state that does not exist, and the API
    // answers 400 rather than turning repeat on.
    expect(apiRepeat("all")).toBe("context");
    expect(apiRepeat("one")).toBe("track");
    expect(apiRepeat("off")).toBe("off");
  });
});

describe("the clock a snapshot is published with", () => {
  it("moves at real time while playing and stands still when paused", () => {
    expect(anchorFor(30_000, true, 1_000)).toEqual({ positionMs: 30_000, atMs: 1_000, speed: 1 });
    expect(anchorFor(30_000, false, 1_000)).toEqual({ positionMs: 30_000, atMs: 1_000, speed: 0 });
  });
});
