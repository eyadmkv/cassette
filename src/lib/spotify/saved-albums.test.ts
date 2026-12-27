import { describe, expect, it, vi } from "vitest";
import { createSavedAlbumIndexScan } from "../saved-album-index";
import { createCatalog } from "./catalog";

describe("savedAlbums", () => {
  it("keeps the date Spotify sends with each saved album", async () => {
    const get = vi.fn(async () => ({
      items: [
        { added_at: "2026-03-14T09:26:53Z", album: { id: "a1", name: "Dated" } },
        { album: { id: "a2", name: "Undated" } },
      ],
      total: 2,
      next: null,
    }));
    const page = await createCatalog({ get } as never).savedAlbums();

    expect(page.items.map((album) => album.addedAt)).toEqual(["2026-03-14T09:26:53Z", undefined]);
  });

  it("keeps it in the saved-album index the shelf reads", async () => {
    const get = vi.fn(async () => ({
      items: [{ added_at: "2026-03-14T09:26:53Z", album: { id: "a1", name: "Dated" } }],
      total: 1,
      next: null,
    }));
    const scan = createSavedAlbumIndexScan(createCatalog({ get } as never), 0);
    scan.start();

    await vi.waitFor(() => expect(scan.getSnapshot().status).toBe("complete"));
    expect(scan.getSnapshot().items[0].addedAt).toBe("2026-03-14T09:26:53Z");
  });
});
