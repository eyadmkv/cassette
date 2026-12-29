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

  it("puts the cover on the tape at the size the tape's face draws it", () => {
    // The face is about 110px wide, so the tape asks for the 300px cover, not the 640px one.
    const item = mixtapeItem({
      id: "pl-5",
      uri: "spotify:playlist:pl-5",
      name: "Late night, Bilbeis",
      image: "https://i.scdn.co/image/large.jpg",
      spineImage: "https://i.scdn.co/image/medium.jpg",
    });
    expect(item.spineImage).toBe("https://i.scdn.co/image/medium.jpg");
    expect(item.image).toBe("https://i.scdn.co/image/large.jpg");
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
