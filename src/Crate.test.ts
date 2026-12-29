// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Album } from "./lib/spotify/types";

/**
 * The palette is the one thing on the crate that is not visible in the markup: it is sampled in an
 * effect from a URL the component chooses, so a still or a static render cannot tell the right
 * file from the wrong one. This watches the URLs the sampler is actually handed.
 */
const sampled: string[] = [];

vi.mock("./lib/spine-art", () => ({
  sampleCoverPalette: (url?: string) => {
    if (url) sampled.push(url);
    return Promise.resolve(url ? { spineSurface: "#123456" } : null);
  },
}));

const { Crate } = await import("./Crate");
const { buildCrate } = await import("./lib/crate");

/** One record with a size ladder: the sleeve file and the smaller one a spine can sample. */
const album = (id: string, artist: string): Album => ({
  id,
  uri: `spotify:album:${id}`,
  name: `Record ${id}`,
  artists: artist,
  artistIds: [`artist-${artist.toLowerCase()}`],
  image: `https://covers.example/${id}-large.jpg`,
  spineImage: `https://covers.example/${id}-medium.jpg`,
});

const crate = buildCrate([
  album("a1", "Ada"),
  album("a2", "Ada"),
  album("b1", "Bo"),
  album("c1", "Cy"),
  album("d1", "Di"),
  album("e1", "Ed"),
  album("f1", "Fl"),
]);

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** The artist tab's key, which is what the palette map is keyed by. */
const artistIndex = (artist: string): number =>
  crate.items.findIndex((item) => item.kind === "artist" && item.artist === artist);

async function mount(initialFront: number) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(Crate, { crate, deckHeight: 300, initialFront }));
  });
  // The palette effect settles a promise before it writes its colours.
  await act(async () => { await Promise.resolve(); });
}

async function press(key: string) {
  const box = host!.querySelector('[role="listbox"]');
  if (!box) throw new Error("the crate did not draw its box");
  await act(async () => {
    box.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  await act(async () => { await Promise.resolve(); });
}

beforeEach(() => {
  sampled.length = 0;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no ResizeObserver and measures every element as empty; the crate would draw one
  // slot and the test would pass on a crate that has nothing behind its front record.
  vi.stubGlobal("ResizeObserver", class {
    observe() { /* the crate measures once, and the box is told its width below */ }
    unobserve() { /* nothing to stop observing */ }
    disconnect() { /* nothing to release */ }
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 400,
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

describe("the crate's palettes", () => {
  it("samples the record at the front from its sleeve file and every spine from the small one", async () => {
    await mount(artistIndex("Ada"));
    expect(sampled).toContain("https://covers.example/a1-large.jpg");
    expect(sampled).not.toContain("https://covers.example/a1-medium.jpg");
    // The spines standing behind it are strips of ink: they take the small variant.
    expect(sampled).toContain("https://covers.example/b1-medium.jpg");
    expect(sampled).toContain("https://covers.example/c1-medium.jpg");
    expect(sampled).not.toContain("https://covers.example/b1-large.jpg");
  });

  it("moves the largest to whatever record is at the front when the crate is flipped", async () => {
    await mount(artistIndex("Ada"));
    sampled.length = 0;
    await press("End");
    // The record that arrived at the front is the one the sleeve is drawn from now.
    expect(sampled).toContain("https://covers.example/f1-large.jpg");
    expect(sampled).not.toContain("https://covers.example/f1-medium.jpg");
  });
});
