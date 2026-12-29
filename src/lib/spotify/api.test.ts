import { describe, expect, it, vi } from "vitest";
import { createApi, isPlayerPath, readRetryAfter, SpotifyApiError } from "./api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("api client", () => {
  it("passes an AbortSignal through to the network request", async () => {
    const controller = new AbortController();
    let receivedSignal: AbortSignal | null | undefined;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      receivedSignal = init?.signal;
      return json({ ok: true });
    });
    const api = createApi({ getToken: async () => "t", fetchImpl });

    await api.put("/me/player/pause", undefined, controller.signal);

    expect(receivedSignal).toBe(controller.signal);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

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

  it("does not retry a 401 while another request has parked a rate limit", async () => {
    // The 401's body is held open, so another call can hit a limit while it is being read:
    // that is the window the retry used to jump.
    let openGate = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    const unauthorized = {
      ok: false,
      status: 401,
      headers: new Headers(),
      text: async () => {
        await gate;
        return "";
      },
    } as unknown as Response;
    const limited = {
      ok: false,
      status: 429,
      headers: new Headers({ "Retry-After": "30" }),
      text: async () => "",
    } as unknown as Response;
    const fetchImpl = vi.fn(async (url: string) =>
      url.endsWith("/me") ? unauthorized : limited,
    );
    const api = createApi({ getToken: async () => "t", fetchImpl });

    const pending = api.get("/me").catch((error: unknown) => error);
    await api.get("/me/player/recently-played").catch(() => undefined);
    openGate();

    const error = (await pending) as SpotifyApiError;
    expect(error.kind).toBe("rate-limit");
    // The 401 and the limited call, and no retry of the first one.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("gives up on a second 401 with an auth error", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/me")).rejects.toMatchObject({ kind: "auth" });
  });

  it("maps an explicit Premium error to a Premium message", async () => {
    const fetchImpl = vi.fn(async () => json({ error: { message: "Premium required" } }, 403));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.put("/me/player/play")).rejects.toMatchObject({
      kind: "premium",
      message: expect.stringContaining("Spotify Premium is required"),
    });
  });


  it("keeps endpoint, status and Spotify body on generic failures", async () => {
    const responseBody = JSON.stringify({ error: { status: 400, message: "Invalid device id" } });
    const fetchImpl = vi.fn(async () => new Response(responseBody, { status: 400 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });

    const error = (await api.put("/me/player/pause?device_id=bad").catch(
      (cause: unknown) => cause,
    )) as SpotifyApiError;

    expect(error).toMatchObject({
      kind: "unknown",
      status: 400,
      method: "PUT",
      path: "/me/player/pause?device_id=bad",
      responseBody,
    });
    expect(error.message).toContain("PUT /me/player/pause?device_id=bad");
    expect(error.message).toContain(responseBody);
  });

  it("maps an insufficient-scope error to an actionable permission message", async () => {
    const fetchImpl = vi.fn(
      async () => json({ error: { message: "Insufficient client scope" } }, 403),
    );
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/me/albums")).rejects.toMatchObject({
      kind: "permission",
      message: expect.stringContaining("Reconnect in Settings"),
    });
  });

  it("does not describe an unexplained 403 as a Premium requirement", async () => {

    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/me/albums")).rejects.toMatchObject({
      kind: "forbidden",
      message: expect.stringContaining("Spotify access tier"),
    });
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

  it("does not blame the device for a 404 on a read that only shares the prefix", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/me/player/recently-played?limit=20")).rejects.toMatchObject({
      kind: "not-found",
    });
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

  it("asks for five seconds when Spotify sends no Retry-After", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 429 }));
    const api = createApi({ getToken: async () => "t", fetchImpl });
    const error = (await api.get("/me").catch((cause: unknown) => cause)) as SpotifyApiError;
    expect(error.kind).toBe("rate-limit");
    expect(error.retryAfterMs).toBe(5_000);
    expect(error.message).toBe("Spotify is limiting requests. Try again in 5 seconds.");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sends nothing while a rate-limit cooldown is running", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(null, { status: 429, headers: { "Retry-After": "30" } }),
    );
    const api = createApi({ getToken: async () => "t", fetchImpl });
    await expect(api.get("/me")).rejects.toMatchObject({ kind: "rate-limit" });
    expect(api.limitedForMs()).toBeGreaterThan(0);

    await expect(api.put("/me/player/play")).rejects.toMatchObject({ kind: "rate-limit" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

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

describe("every common failure says what to do next", () => {
  const messageFor = async (status: number, body: unknown, path = "/me/player/play") => {
    const api = createApi({ getToken: async () => "t", fetchImpl: async () => json(body, status) });
    return api.put(path).then(
      () => "",
      (error: Error) => error.message,
    );
  };

  it.each([
    [401, {}, "Connect again"],
    [403, { error: { message: "Insufficient client scope" } }, "Reconnect in Settings"],
    [403, { error: { reason: "PREMIUM_REQUIRED" } }, "Connect a Premium account"],

    [403, {}, "Check that the account"],
    [404, {}, "Play here instead"],
    [429, {}, "Try again in"],
    [500, {}, "Try again in a moment"],
    [502, {}, "Try again in a moment"],
    [400, {}, "Try again"],
  ])("%i %j", async (status, body, action) => {
    expect(await messageFor(status, body)).toContain(action);
  });

  it("tells a missing item apart from a missing device", async () => {
    expect(await messageFor(404, {}, "/albums/x")).toContain("go back");
  });

  it("holds every request for a 503's Retry-After and says why", async () => {
    let time = 0;
    const fetchImpl = vi.fn(async () => new Response("", { status: 503, headers: { "Retry-After": "30" } }));
    const api = createApi({ getToken: async () => "t", fetchImpl, now: () => time });

    await expect(api.get("/me")).rejects.toMatchObject({ status: 503, retryAfterMs: 30_000 });
    await expect(api.get("/me/albums")).rejects.toThrow("Spotify is unavailable. Try again in 30 seconds.");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    time = 30_000;
    await expect(api.get("/me")).rejects.toMatchObject({ status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("which paths belong to the player", () => {
  it("counts the commands and the transfer", () => {
    for (const path of [

      "/me/player",
      "/me/player/play?device_id=x",
      "/me/player/pause",
      "/me/player/next?device_id=x",
      "/me/player/previous",
      "/me/player/seek?position_ms=1",
      "/me/player/volume?volume_percent=50",
      "/me/player/queue?uri=spotify:track:1",
      "/me/player/shuffle?state=true",
      "/me/player/repeat?state=off",
    ]) {
      expect(isPlayerPath(path)).toBe(true);
    }
  });

  it("leaves reads and look-alikes alone", () => {
    for (const path of [
      "/me/player/recently-played?limit=20",
      "/me/player/playback",
      "/me/albums",
      "/albums/abc",
    ]) {
      expect(isPlayerPath(path)).toBe(false);
    }
  });
});

describe("Retry-After", () => {
  it("reads seconds", () => {
    expect(readRetryAfter("2")).toBe(2);
    expect(readRetryAfter(" 1.5 ")).toBe(1.5);
  });


  it("falls back to five seconds rather than one", () => {
    expect(readRetryAfter(null)).toBe(5);
    expect(readRetryAfter("")).toBe(5);
    expect(readRetryAfter("soon")).toBe(5);
  });

  it("understands an HTTP date", () => {
    const now = Date.parse("2026-12-26T14:00:00Z");
    expect(readRetryAfter("Sat, 26 Dec 2026 14:00:12 GMT", now)).toBe(12);
    expect(readRetryAfter("Sat, 26 Dec 2026 13:00:00 GMT", now)).toBe(5);
  });

  it("caps a nonsense wait", () => {
    expect(readRetryAfter("999999")).toBe(300);
  });
});
