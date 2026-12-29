import { describe, expect, it, vi } from "vitest";
import { createApi } from "./api";
import { MAX_IDS, savedIn, saveTrack, unsaveTrack } from "./library";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const client = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) =>
  createApi({ getToken: async () => "token", fetchImpl });

describe("saving a song", () => {
  it("sends a PUT to the saved tracks with the song's id", async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET" });
      return new Response(null, { status: 204 });
    });

    await saveTrack(client(fetchImpl), "track-1");

    expect(calls).toEqual([
      { url: "https://api.spotify.com/v1/me/tracks?ids=track-1", method: "PUT" },
    ]);
  });

  it("sends a DELETE to take it back out", async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET" });
      return new Response(null, { status: 204 });
    });

    await unsaveTrack(client(fetchImpl), "track-1");

    expect(calls).toEqual([
      { url: "https://api.spotify.com/v1/me/tracks?ids=track-1", method: "DELETE" },
    ]);
  });

  it("refuses to send a request with no song in it", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    await expect(saveTrack(client(fetchImpl), "")).rejects.toThrow("id");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("asking which songs are saved", () => {
  it("asks about the ids in the order given and keeps the answers in that order", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      return json([true, false]);
    });

    const flags = await savedIn(client(fetchImpl), ["a", "b"]);

    expect(urls).toEqual(["https://api.spotify.com/v1/me/tracks/contains?ids=a%2Cb"]);
    expect(flags).toEqual([true, false]);
  });

  it("asks about no more than Spotify will answer at once", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      return json(Array.from({ length: MAX_IDS }, () => true));
    });

    const ids = Array.from({ length: MAX_IDS + 5 }, (_, index) => `id-${index}`);
    const flags = await savedIn(client(fetchImpl), ids);

    expect(urls).toHaveLength(1);
    expect(urls[0]!.split("ids=")[1]!.split("%2C")).toHaveLength(MAX_IDS);
    expect(flags).toHaveLength(MAX_IDS);
  });

  it("sends nothing for an empty list, and answers nothing", async () => {
    const fetchImpl = vi.fn(async () => json([]));
    await expect(savedIn(client(fetchImpl), [])).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("treats anything but a yes as a no", async () => {
    const fetchImpl = vi.fn(async () => json([true, null, "true"]));
    await expect(savedIn(client(fetchImpl), ["a", "b", "c"])).resolves.toEqual([
      true,
      false,
      false,
    ]);
  });
});
