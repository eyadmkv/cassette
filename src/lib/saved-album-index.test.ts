import { describe, expect, it, vi } from "vitest";
import { SpotifyApiError } from "./spotify/api";
import type { Album } from "./spotify/types";
import { createSavedAlbumIndexScan } from "./saved-album-index";

const album = (id: string, name: string): Album => ({ id, uri: `spotify:album:${id}`, name, artists: "Artist" });
const wait = (milliseconds = 10) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

describe("saved album index scan", () => {
  it("indexes each page in collection order and marks the complete alphabet", async () => {
    const savedAlbums = vi.fn(async (offset = 0) =>
      offset === 0
        ? { items: [album("a1", "Afterglow"), album("b1", "Blue")], total: 3, next: 2 }
        : { items: [album("a2", "Another")], total: 3, next: null },
    );
    const scan = createSavedAlbumIndexScan({ savedAlbums } as never, 0);
    scan.start();
    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("complete"));
    expect(scan.getSnapshot().items.map((item) => item.id)).toEqual(["a1", "b1", "a2"]);
    expect(scan.getSnapshot().index.A).toEqual({ count: 2, firstIndex: 0 });
    expect(scan.getSnapshot().index.B).toEqual({ count: 1, firstIndex: 1 });
    expect(scan.getSnapshot().total).toBe(3);
    expect(savedAlbums.mock.calls.map(([offset]) => offset)).toEqual([0, 2]);
  });

  it("paces pages instead of requesting them back-to-back", async () => {
    const savedAlbums = vi.fn(async (offset = 0) =>
      offset === 0
        ? { items: [album("a1", "A")], total: 2, next: 1 }
        : { items: [album("b1", "B")], total: 2, next: null },
    );
    const scan = createSavedAlbumIndexScan({ savedAlbums } as never, 60);
    scan.start();
    await wait(10);
    expect(scan.getSnapshot().scannedPages).toBe(1);
    await wait(20);
    expect(savedAlbums).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("complete"));
    expect(savedAlbums).toHaveBeenCalledTimes(2);
  });

  it("keeps the last offset and resumes it after a recoverable scan failure", async () => {
    const savedAlbums = vi
      .fn()
      .mockResolvedValueOnce({ items: [album("a1", "A")], total: 2, next: 1 })
      .mockRejectedValueOnce(new Error("temporary network error"))
      .mockResolvedValueOnce({ items: [album("b1", "B")], total: 2, next: null });
    const scan = createSavedAlbumIndexScan({ savedAlbums } as never, 0);
    scan.start();
    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("partial"));
    expect(scan.getSnapshot().next).toBe(1);
    expect(scan.getSnapshot().items).toHaveLength(1);
    scan.resume();
    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("complete"));
    expect(savedAlbums.mock.calls.map(([offset]) => offset)).toEqual([0, 1, 1]);
  });

  it("waits through the API retry-after cooldown before trying a limited page again", async () => {
    const savedAlbums = vi
      .fn()
      .mockResolvedValueOnce({ items: [album("a1", "A")], total: 2, next: 1 })
      .mockRejectedValueOnce(new SpotifyApiError("rate limited", "rate-limit", 429, 100))
      .mockResolvedValueOnce({ items: [album("b1", "B")], total: 2, next: null });
    const scan = createSavedAlbumIndexScan({ savedAlbums } as never, 0);
    scan.start();
    await vi.waitFor(() => expect(scan.getSnapshot().message).toMatch(/pause/i));
    await wait(100);
    expect(savedAlbums).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("complete"), { timeout: 2500 });
    expect(savedAlbums).toHaveBeenCalledTimes(3);
  });

  it("leaves an incomplete scan partial when the source omitted rows", async () => {
    const savedAlbums = vi.fn(async () => ({ items: [album("a1", "A")], total: 2, next: null }));
    const scan = createSavedAlbumIndexScan({ savedAlbums } as never, 0);
    scan.start();
    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("partial"));
    expect(scan.getSnapshot().index.A?.count).toBe(1);
    expect(scan.getSnapshot().next).toBe(0);
    expect(scan.getSnapshot().message).toMatch(/partial/i);
  });
});
