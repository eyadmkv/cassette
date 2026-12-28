import { describe, expect, it } from "vitest";
import { mixtapeItem } from "./mixtape";
import { tapeWidth } from "./wall";

describe("mixtapeItem", () => {
  it("prints the playlist's own cover with the name and the track count", () => {
    const item = mixtapeItem({
      id: "pl-1",
      uri: "spotify:playlist:pl-1",
      name: "Late night, Bilbeis",
      trackCount: 12,
      image: "https://i.scdn.co/image/cover.jpg",
    });
    // The playlist's own cover prints on the tape; only a coverless one falls back to paper.
    expect(item.face).toBe("art");
    expect(item.image).toBe("https://i.scdn.co/image/cover.jpg");
    expect(item.subtitle).toBe("12 tracks");
    expect(item.trackCount).toBe(12);
  });

  it("leaves the count line off when Spotify has not said how many tracks", () => {
    const item = mixtapeItem({ id: "pl-2", uri: "spotify:playlist:pl-2", name: "Untitled" });
    expect(item.subtitle).toBeUndefined();
    expect(item.face).toBe("paper");
  });

  it("gets its width from the same track-count rule the albums use", () => {
    const long = mixtapeItem({ id: "pl-3", uri: "spotify:playlist:pl-3", name: "Long", trackCount: 40 });
    const short = mixtapeItem({ id: "pl-4", uri: "spotify:playlist:pl-4", name: "Short", trackCount: 2 });
    expect(tapeWidth(long.id, long.trackCount)).toBe(122);
    expect(tapeWidth(short.id, short.trackCount)).toBeLessThan(tapeWidth(long.id, long.trackCount));
  });
});
