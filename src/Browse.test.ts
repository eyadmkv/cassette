import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Browse, artistCredits } from "./Browse";
import type { Catalog } from "./lib/spotify/catalog";
import { DEFAULT_SHELF_SETTINGS } from "./lib/shelf-settings";

// A catalog that never answers, so the page stays on the frame every detail page draws its way
// out in. Nothing here needs the answer: the header is not part of the loaded state.
const silent = new Promise<never>(() => undefined);
const catalog = {
  album: () => silent,
  albumTracks: () => silent,
  artist: () => silent,
  artistAlbums: () => silent,
  playlist: () => silent,
  playlistTracks: () => silent,
} as unknown as Catalog;

const render = (canGoBack: boolean) =>
  renderToStaticMarkup(
    createElement(Browse, {
      route: { name: "album", id: "probe" },
      catalog,
      canGoBack,
      onBack: () => undefined,
      onOpen: () => undefined,
      onPlayTracks: () => undefined,
      onPlayContext: () => undefined,
      onQueue: () => undefined,
      onRememberLocalTracks: () => undefined,
      shelfSettings: DEFAULT_SHELF_SETTINGS,
    }),
  );

it("a detail page with nothing behind it offers Library rather than a dead Back", () => {
  const markup = render(false);
  expect(markup).toContain(">Library</button>");
  expect(markup).not.toContain('disabled=""');
});

it("a detail page with history behind it keeps Back", () => {
  const markup = render(true);
  expect(markup).toContain(">Back</button>");
  expect(markup).not.toContain(">Library</button>");
});

it("an album's artists pair with their ids when the two lists line up", () => {
  expect(artistCredits({ artists: "Autechre, Boards of Canada", artistIds: ["a", "b"] })).toEqual([
    { id: "a", name: "Autechre" },
    { id: "b", name: "Boards of Canada" },
  ]);
});

it("an album with no artist ids prints the name rather than linking nowhere", () => {
  expect(artistCredits({ artists: "Autechre" })).toBeNull();
});

it("names that cannot be split to match the ids stay plain text", () => {
  expect(artistCredits({ artists: "Earth, Wind & Fire", artistIds: ["earth-wind-fire"] })).toBeNull();
});
