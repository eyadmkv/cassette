import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MiniPlayer } from "./MiniPlayer";
import type { Track } from "./lib/playback";

const track = (extra: Partial<Track> = {}): Track => ({
  id: "spotify:track:1",
  title: "Untitled",
  artist: "Someone",
  album: "Somewhere",
  durationMs: 240_000,
  ...extra,
});

const markup = (subject: Track | null) =>
  renderToStaticMarkup(
    createElement(MiniPlayer, {
      track: subject,
      playing: true,
      pausable: true,
      position: 0,
      duration: 240_000,
      shuffle: false,
      repeat: "off" as const,
      ready: true,
      draft: null,
      setDraft: () => undefined,
      onSeek: () => undefined,
      onToggle: () => undefined,
      onPrevious: () => undefined,
      onNext: () => undefined,
      onShuffle: () => undefined,
      onRepeat: () => undefined,
    }),
  );

it("draws the 56px cover from the small variant, not the deck's 640", () => {
  const html = markup(track({ artworkUrl: "https://i.scdn.co/image/large.jpg", leadArtworkUrl: "https://i.scdn.co/image/medium.jpg" }));
  expect(html).toContain('src="https://i.scdn.co/image/medium.jpg"');
  expect(html).not.toContain("large.jpg");
});

it("still draws a cover when the track carries only the one URL", () => {
  const html = markup(track({ artworkUrl: "https://i.scdn.co/image/large.jpg" }));
  expect(html).toContain('src="https://i.scdn.co/image/large.jpg"');
});

it("draws the cassette, not a broken picture, when there is nothing playing", () => {
  const html = markup(null);
  expect(html).not.toContain("<img");
  expect(html).toContain("mini-tape");
});
