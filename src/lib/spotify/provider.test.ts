import { describe, expect, it } from "vitest";
import { anchorFor, apiRepeat, mapSdkState, orderFrom, tickPosition } from "./provider";
import { fillTrackFields } from "../playback";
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

  it("carries the four fields a fuller track description supplies", () => {
    // Dropping these made the lyrics lookup fall back to title and artist alone.
    const mapped = mapSdkState(
      state({
        track_window: {
          current_track: {
            uri: "spotify:track:1",
            name: "Window Seat",
            duration_ms: 180_000,
            disc_number: 2,
            popularity: 55,
            external_ids: { isrc: "GBAYE0000001" },
            external_urls: { spotify: "https://open.spotify.com/track/1" },
            artists: [{ name: "The Paper Lanterns" }],
            album: { name: "Night Buses", uri: "spotify:album:1", images: [] },
          },
        },
      }),
    );
    expect(mapped.track).toMatchObject({
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/1",
    });
  });

  it("carries the same fields in the flat shape, and rejects values that are not usable", () => {
    const flat = mapSdkState(
      state({
        track_window: {
          current_track: {
            uri: "spotify:track:1",
            name: "Window Seat",
            isrc: "GBAYE0000001",
            discNumber: 3,
            spotifyUrl: "https://open.spotify.com/track/1",
            popularity: 41,
            artists: [{ name: "The Paper Lanterns" }],
            album: { name: "Night Buses", uri: "spotify:album:1", images: [] },
          },
        },
      }),
    );
    expect(flat.track).toMatchObject({
      isrc: "GBAYE0000001",
      discNumber: 3,
      popularity: 41,
      spotifyUrl: "https://open.spotify.com/track/1",
    });

    const unusable = mapSdkState(
      state({
        track_window: {
          current_track: {
            uri: "spotify:track:1",
            name: "Window Seat",
            disc_number: 0,
            popularity: Number.NaN,
            external_urls: { spotify: "https://example.com/track/1" },
            artists: [{ name: "The Paper Lanterns" }],
            album: { name: "Night Buses", uri: "spotify:album:1", images: [] },
          },
        },
      }),
    );
    expect(unusable.track?.discNumber).toBeUndefined();
    expect(unusable.track?.popularity).toBeUndefined();
    expect(unusable.track?.spotifyUrl).toBeUndefined();
    expect(unusable.track?.isrc).toBeUndefined();
  });

  it("has no track before playback starts", () => {
    expect(mapSdkState(state({ track_window: {} })).track).toBeNull();
  });
});

describe("the volume in the mapping", () => {
  it("takes the volume the caller read from the player", () => {
    expect(mapSdkState(state(), 0.42).volume).toBeCloseTo(0.42);
  });

  it("takes a volume the payload itself carried, clamped to the knob's range", () => {
    expect(mapSdkState(state({ volume: 0.3 })).volume).toBeCloseTo(0.3);
    expect(mapSdkState(state({ volume: 1.4 })).volume).toBe(1);
    expect(mapSdkState(state({ volume: -0.2 })).volume).toBe(0);
  });

  it("prefers the player's own reading over the payload's", () => {
    expect(mapSdkState(state({ volume: 0.3 }), 0.42).volume).toBeCloseTo(0.42);
  });

  it("leaves volume out when nobody knows it, so the snapshot's own value stands", () => {
    // Omitting it is the point: applying the patch preserves the current
    // volume (born at the player's creation volume) instead of resetting
    // the knob to 100% until the poll catches up.
    expect(mapSdkState(state())).not.toHaveProperty("volume");
    expect(mapSdkState(state({ volume: Number.NaN }), Number.NaN)).not.toHaveProperty("volume");
    expect(mapSdkState(state(), Number.NaN).volume).toBeUndefined();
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

describe("the clock while the window is hidden", () => {
  const playing = {
    playing: true,
    positionMs: 30_000,
    durationMs: 200_000,
    positionAnchor: { positionMs: 30_000, atMs: 1_000, speed: 1 },
  };

  it("does not advance while the window is hidden", () => {
    // Nothing is drawn, so a tick here would only re-render a window nobody can see.
    expect(tickPosition(playing, true, 2_000)).toBeNull();
  });

  it("comes back to where the song actually is, not one second on from where it stopped", () => {
    // The window was away for a minute: the anchor says the song moved on without it.
    expect(tickPosition(playing, false, 61_000)).toBe(90_000);
  });

  it("stops at the end of the track", () => {
    expect(tickPosition(playing, false, 10_000_000)).toBe(200_000);
  });

  it("moves a second on when there is no anchor to read", () => {
    const unanchored = { playing: true, positionMs: 30_000, durationMs: 200_000 };
    expect(tickPosition(unanchored, false, 5_000)).toBe(31_000);
  });

  it("does not move when nothing is playing or nothing is timed", () => {
    expect(tickPosition({ ...playing, playing: false }, false, 61_000)).toBeNull();
    expect(tickPosition({ ...playing, durationMs: 0 }, false, 61_000)).toBeNull();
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
