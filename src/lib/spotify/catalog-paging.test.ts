import { describe, expect, it } from "vitest";
import { createCatalog, isInvalidLimit, PAGE_LIMITS } from "./catalog";
import type { Api } from "./api";

/** The body Spotify sends when it will not take the limit we asked for. */
const invalidLimit = () =>
  Object.assign(new Error("Invalid limit"), {
    status: 400,
    responseBody: '{"error":{"status":400,"message":"Invalid limit"}}',
  });

const albumPage = () => ({
  items: [{ id: "a1", name: "An album", uri: "spotify:album:a1", artists: [{ id: "ar1", name: "An artist" }], images: [] }],
  total: 1,
  next: null,
});

/** An api that rejects any limit above `accepted` and records what it was asked for. */
function fakeApi(accepted: number) {
  const limits: number[] = [];
  const api = {
    get: async (path: string) => {
      const limit = Number(new URL(path, "https://api.spotify.test").searchParams.get("limit"));
      limits.push(limit);
      if (limit > accepted) throw invalidLimit();
      return albumPage();
    },
  } as unknown as Api;
  return { api, limits };
}

describe("paged endpoints", () => {
  it("retries once at the smaller limit, remembers it, and never surfaces the error", async () => {
    const { api, limits } = fakeApi(10);
    const catalog = createCatalog(api);

    const first = await catalog.savedAlbums(0);
    expect(first.items).toHaveLength(1);
    expect(limits).toEqual([PAGE_LIMITS["/me/albums"].limit, PAGE_LIMITS["/me/albums"].minimum]);

    // The smaller size is remembered for the rest of the session: one request, no retry.
    await catalog.savedAlbums(50);
    expect(limits.slice(2)).toEqual([PAGE_LIMITS["/me/albums"].minimum]);
  });

  it("asks the artist albums endpoint at the limit it accepts, with no retry", async () => {
    const { api, limits } = fakeApi(10);
    const catalog = createCatalog(api);

    await catalog.artistAlbums("ar1", 0);
    expect(limits).toEqual([PAGE_LIMITS["/artists/albums"].limit]);
  });

  it("recognises only a limit complaint as one", () => {
    expect(isInvalidLimit(invalidLimit())).toBe(true);
    expect(isInvalidLimit(Object.assign(new Error("Invalid limit"), { status: 500 }))).toBe(false);
    expect(isInvalidLimit(new Error("Invalid limit"))).toBe(false);
    expect(isInvalidLimit(Object.assign(new Error("Not found"), { status: 400 }))).toBe(false);
  });
});
