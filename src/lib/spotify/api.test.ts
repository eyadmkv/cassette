import { describe, expect, it, vi } from "vitest";
import { createApi, SpotifyApiError } from "./api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("api client", () => {
  it("sends the bearer token", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.spotify.com/v1/me");
      expect((init?.headers as Headers).get("Authorization")).toBe("Bearer token-1");
      return json({ ok: true });
    });
    const api = createApi({ getToken: async () => "token-1", fetchImpl });
    await expect(api.get("/me")).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refreshes and retries once after a 401", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(json({ ok: true }));
    const getToken = vi.fn(async (force?: boolean) => (force ? "token-2" : "token-1"));
    const api = createApi({ getToken, fetchImpl });

    await expect(api.get("/me")).resolves.toEqual({ ok: true });
    expect(getToken).toHaveBeenCalledWith(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("gives up on a second 401 with an auth error", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/me")).rejects.toMatchObject({ kind: "auth" });
  });

  it("explains a 403 as a Premium or permission problem", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.put("/me/player/play")).rejects.toMatchObject({ kind: "premium" });
  });

  it("treats a 404 from a player endpoint as the device not being ready", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.put("/me/player/pause")).rejects.toMatchObject({ kind: "device" });
  });

  it("keeps a 404 elsewhere as a missing item", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/albums/nope")).rejects.toMatchObject({ kind: "not-found" });
  });

  it("retries a short rate limit and reports a long one", async () => {
    const shortLimit = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "1" } }))
      .mockResolvedValueOnce(json({ ok: true }));
    const api = createApi({ getToken: async () => "t", fetchImpl: shortLimit });
    await expect(api.get("/me")).resolves.toEqual({ ok: true });

    const longLimit = vi.fn(
      async () => new Response(null, { status: 429, headers: { "Retry-After": "30" } }),
    );
    const strict = createApi({ getToken: async () => "t", fetchImpl: longLimit });
    await expect(strict.get("/me")).rejects.toMatchObject({ kind: "rate-limit" });
    expect(longLimit).toHaveBeenCalledTimes(1);
  });

  it("reports an unreachable Spotify as a network error, not a crash", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const api = createApi({ getToken: async () => "t", fetchImpl });
    const error = await api.get("/me").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SpotifyApiError);
    expect((error as SpotifyApiError).kind).toBe("network");
  });

  it("returns null for an empty body", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.put("/me/player/pause")).resolves.toBeNull();
  });
});
