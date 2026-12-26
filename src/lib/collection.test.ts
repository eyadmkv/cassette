import { describe, expect, it } from "vitest";
import { addPage, emptyCollection, type CollectionPage } from "./collection";
import { createCatalog } from "./spotify/catalog";
import type { Api } from "./spotify/api";

/** Follow `next` to the end, as repeated presses of Load more do. */
async function readAll<T extends { id: string }, C extends number | string>(
  load: (cursor: C | undefined) => Promise<CollectionPage<T, C>>,
  keepRepeats = false,
) {
  let state = emptyCollection<T, C>();
  let cursor: C | undefined;
  for (let requests = 0; requests < 20; requests += 1) {
    state = addPage(state, await load(cursor), cursor, { keepRepeats });
    if (state.next === null) return state;
    cursor = state.next;

  }
  throw new Error("The collection never ended.");
}

const catalogOf = (respond: (url: URL) => unknown) => {
  const paths: string[] = [];
  const api = {
    get: async (path: string) => {
      paths.push(path);
      return respond(new URL(path, "https://x.test"));
    },
  } as unknown as Api;
  return { catalog: createCatalog(api), paths };
};

const track = (n: number) => ({ uri: `spotify:track:${n}`, name: `Track ${n}` });


/** `rows` served by offset and limit, the way Spotify's paging object does it. */
const byOffset = (rows: unknown[]) => (url: URL) => {
  const offset = Number(url.searchParams.get("offset"));
  const limit = Number(url.searchParams.get("limit"));
  const end = offset + limit;
  return { items: rows.slice(offset, end), total: rows.length, next: end < rows.length ? "more" : null };
};

describe("collection paging", () => {
  it("reaches every liked track when some rows are unusable", async () => {
    const rows = Array.from({ length: 120 }, (_, n) => ({ track: n % 10 === 0 ? null : track(n) }));
    const { catalog, paths } = catalogOf(byOffset(rows));

    const all = await readAll((offset: number | undefined) => catalog.likedTracks(offset));


    expect(all.items).toHaveLength(108);
    expect(all.total).toBe(120);
    expect(paths.map((path) => new URL(path, "https://x.test").searchParams.get("offset"))).toEqual([
      "0",
      "50",
      "100",
    ]);
  });

  it("continues past a whole page of unusable rows", async () => {
    const rows = Array.from({ length: 60 }, (_, n) => ({ item: n < 50 ? null : track(n) }));
    const { catalog } = catalogOf(byOffset(rows));
    const all = await readAll((offset: number | undefined) => catalog.playlistTracks("p", offset), true);
    expect(all.items).toHaveLength(10);
  });


  it("keeps a track a playlist holds twice", async () => {
    const rows = Array.from({ length: 100 }, (_, n) => ({ item: track(n % 50) }));
    const { catalog } = catalogOf(byOffset(rows));
    const all = await readAll((offset: number | undefined) => catalog.playlistTracks("p", offset), true);
    expect(all.items).toHaveLength(100);
  });

  it("advances by what arrived when Spotify serves less than was asked", async () => {
    const rows = Array.from({ length: 25 }, (_, n) => ({ id: `a${n}`, name: `Album ${n}` }));
    const { catalog } = catalogOf((url) => {
      url.searchParams.set("limit", "10");
      return byOffset(rows)(url);
    });
    const all = await readAll((offset: number | undefined) => catalog.artistAlbums("x", offset));
    expect(all.items).toHaveLength(25);
  });


  it("pages followed artists by cursor, not offset", async () => {
    const artists = Array.from({ length: 70 }, (_, n) => ({ id: `r${n}`, name: `Artist ${n}` }));
    const { catalog, paths } = catalogOf((url) => {
      const after = url.searchParams.get("after");
      const start = after ? artists.findIndex((artist) => artist.id === after) + 1 : 0;
      const items = artists.slice(start, start + 50);
      const more = start + 50 < artists.length;
      return {
        artists: {
          items,
          total: artists.length,
          next: more ? "more" : null,
          cursors: { after: more ? items[items.length - 1].id : null },
        },
      };

    });

    const all = await readAll((after: string | undefined) => catalog.followedArtists(after));

    expect(all.items).toHaveLength(70);
    expect(paths[1]).toContain("after=r49");
    expect(paths.join()).not.toContain("offset");
  });

  it("merges a saved item that moved onto the next page", () => {
    const first = addPage(emptyCollection<{ id: string }>(), { items: [{ id: "a" }], next: 1 }, undefined);
    const second = addPage(first, { items: [{ id: "a" }, { id: "b" }], next: 3 }, 1);
    expect(second.items.map((item) => item.id)).toEqual(["a", "b"]);
    expect(second.next).toBe(3);
  });


  it("stops when the position does not move", () => {
    const state = addPage(emptyCollection<{ id: string }>(), { items: [], next: 50 }, 50);
    expect(state.next).toBeNull();
  });

  it("reports an unreadable response instead of an empty library", async () => {
    const { catalog } = catalogOf(() => null);
    await expect(catalog.savedAlbums()).rejects.toThrow("could not read");
    await expect(catalog.followedArtists()).rejects.toThrow("could not read");
  });
});
