import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LikedDetail } from "./LikedDetail";
import type { Track } from "./lib/playback";

const track: Track = {
  id: "spotify:track:1",
  title: "Ya Waladi (Gene)",
  artist: "Omar Harf",
  album: "YA WALADI (GENE)",
  artworkUrl: "https://example.test/cover.jpg",
  durationMs: 264_000,
};

const panel = (props: Partial<Parameters<typeof LikedDetail>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(LikedDetail, {
      track,
      loaded: 12,
      total: 248,
      canModify: true,
      onToggleSave: () => undefined,
      similar: [],
      similarHeading: "",
      ...props,
    }),
  );

describe("the panel beside the list", () => {
  it("shows the record the hand is on: its cover, its name, its artist, its length", () => {
    const markup = panel();
    expect(markup).toContain("Ya Waladi (Gene)");
    expect(markup).toContain("Omar Harf");
    expect(markup).toContain("YA WALADI (GENE)");
    expect(markup).toContain("4:24");
    expect(markup).toContain("cover.jpg");
  });

  it("carries the heart on the record, not only in the list", () => {
    expect(panel()).toContain("like-button");
    expect(panel({ canModify: false })).toContain("Reconnect to Spotify in Settings");
  });

  it("shows what belongs beside the record, under the heading it was given", () => {
    const markup = panel({
      similar: [{ ...track, id: "spotify:track:2", title: "Harbour Lights", artist: "Marina Fell" }],
      similarHeading: "More from Omar Harf",
    });
    expect(markup).toContain("More from Omar Harf");
    expect(markup).toContain("Harbour Lights");
    expect(markup).toContain("Marina Fell");
  });

  it("shows the collection itself when the hand is on nothing, and says what to do", () => {
    const markup = panel({ track: null });
    expect(markup).toContain("Liked songs");
    expect(markup).toContain("12 of 248 songs");
    expect(markup).toContain("Point at a song");
    // A collection is not one record, so it shows a stack rather than one square: a single flat
    // square there reads as a cover that failed to load.
    expect(markup).toContain("detail-stack");
    expect(markup.match(/detail-sleeve/g)?.length).toBe(3);
    expect(markup).not.toContain("like-button");
  });

  it("puts the collection's own covers on the stack", () => {
    const markup = panel({ track: null, covers: ["a.jpg", "b.jpg"] });
    expect(markup).toContain("a.jpg");
    expect(markup).toContain("b.jpg");
  });

  it("counts what has loaded when the collection has no total", () => {
    expect(panel({ track: null, total: null, loaded: 1 })).toContain("1 song");
  });
});
