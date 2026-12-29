import { describe, expect, it, vi } from "vitest";
import {
  AuthError,
  buildAuthorizeUrl,
  canModifyLibrary,
  createTokenSource,
  isExpired,
  LIBRARY_MODIFY_SCOPE,
  parseCallback,
  readTokenResponse,
  redirectUri,
  SCOPES,
} from "./auth";

const STATE = "the-state-we-generated";

describe("callback handling", () => {
  it("accepts a code whose state matches", () => {
    const result = parseCallback("code=abc&state=" + STATE, STATE);
    expect(result).toEqual({ kind: "code", code: "abc", state: STATE });
  });

  it("rejects a callback whose state belongs to another request", () => {
    expect(() => parseCallback("code=abc&state=someone-else", STATE)).toThrow(AuthError);
  });

  it("reports a refusal from Spotify when its state matches", () => {
    const result = parseCallback(
      "error=access_denied&error_description=User%20refused&state=" + STATE,
      STATE,
    );
    expect(result).toMatchObject({ kind: "error", error: "access_denied" });
  });


  it("ignores an error callback that has no state", () => {
    expect(parseCallback("error=access_denied", STATE)).toEqual({ kind: "ignored" });
  });

  it("rejects a denied callback whose state belongs to another attempt", () => {
    expect(() => parseCallback("error=access_denied&state=someone-else", STATE)).toThrow(AuthError);
  });

  it("ignores a callback with no code", () => {
    expect(parseCallback("state=" + STATE, STATE)).toEqual({ kind: "ignored" });
  });
});

describe("authorize url", () => {
  it("asks for PKCE and the minimum scopes, and never for a secret", () => {
    const url = new URL(
      buildAuthorizeUrl({ clientId: "c".repeat(32), state: STATE, challenge: "challenge" }),
    );
    expect(url.origin + url.pathname).toBe("https://accounts.spotify.com/authorize");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri());
    expect(url.searchParams.get("scope")).toBe(SCOPES.join(" "));
    expect(url.searchParams.has("client_secret")).toBe(false);
  });

  it("uses the loopback address and the exact callback path", () => {
    expect(redirectUri()).toBe("http://127.0.0.1:8899/callback");
    expect(redirectUri(54321)).toBe("http://127.0.0.1:54321/callback");
  });
});

describe("token responses", () => {

  it("keeps the previous refresh token when Spotify omits a new one", () => {
    const tokens = readTokenResponse({ access_token: "a", expires_in: 3600 }, "stored-refresh");
    expect(tokens.refreshToken).toBe("stored-refresh");
  });

  it("refuses a response with no refresh token and no previous one", () => {
    expect(() => readTokenResponse({ access_token: "a", expires_in: 3600 })).toThrow(AuthError);
  });

  it("treats a token near its expiry as expired", () => {
    const tokens = { accessToken: "a", refreshToken: "r", expiresAt: 1_000_000 };
    expect(isExpired(tokens, 950_000)).toBe(true);
    expect(isExpired(tokens, 500_000)).toBe(false);
  });
});

function memoryStorage(initial: string | null = null) {
  let stored = initial;
  return {
    load: async () => stored,
    save: async (value: string) => {
      stored = value;
    },
    clear: async () => {
      stored = null;
    },
    get current() {
      return stored;
    },
  };
}


describe("token source", () => {
  it("refreshes once for concurrent callers", async () => {
    const request = vi.fn(async () => ({ access_token: "fresh", expires_in: 3600, refresh_token: "r2" }));
    const storage = memoryStorage("r1");
    const source = createTokenSource({ clientId: "c", storage, request });
    expect(await source.restore()).toBe(true);

    await Promise.all([source.get(true), source.get(true), source.get(true)]);
    // one call for the restore, one shared refresh for the three forced callers
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("returns the stored access token until it is about to expire", async () => {
    let now = 0;
    const request = vi.fn(async () => ({ access_token: "one", expires_in: 3600, refresh_token: "r" }));
    const source = createTokenSource({
      clientId: "c",
      storage: memoryStorage("r"),
      request,
      now: () => now,
    });
    await source.restore();
    expect(await source.get()).toBe("one");
    expect(request).toHaveBeenCalledTimes(1);

    now = 3_550_000; // inside the 60 s safety margin before expiry
    expect(await source.get()).toBe("one");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("clears the stored session when Spotify says the refresh token is dead", async () => {
    const storage = memoryStorage("dead");

    const request = vi.fn(async () => ({ error: "invalid_grant" }));
    const source = createTokenSource({ clientId: "c", storage, request });

    expect(await source.restore()).toBe(false);
    expect(storage.current).toBeNull();
  });

  it("surfaces an offline failure instead of pretending the user signed out", async () => {
    const storage = memoryStorage("stored");
    const request = vi.fn(async () => {
      throw new AuthError("offline", "network");
    });
    const source = createTokenSource({ clientId: "c", storage, request });
    await expect(source.restore()).rejects.toThrow(AuthError);
    expect(storage.current).toBe("stored");
  });

  it("does not restore a late refresh response after the session was forgotten", async () => {
    const storage = memoryStorage("old-refresh");
    let finish: ((value: unknown) => void) | undefined;
    const request = vi.fn(
      () => new Promise<unknown>((resolve) => {
        finish = resolve;
      }),
    );
    const source = createTokenSource({ clientId: "c", storage, request });
    const restoring = source.restore();

    for (let i = 0; i < 10 && !finish; i += 1) await Promise.resolve();
    expect(finish).toBeTypeOf("function");

    await source.forget();

    finish?.({ access_token: "late", refresh_token: "late-refresh", expires_in: 3600 });

    await expect(restoring).resolves.toBe(false);
    expect(storage.current).toBeNull();
    expect(source.current()).toBeNull();
  });

  it("does not persist an authorization response after the attempt is cancelled", async () => {
    const storage = memoryStorage();
    let finish: ((value: unknown) => void) | undefined;
    const request = vi.fn(
      () => new Promise<unknown>((resolve) => {
        finish = resolve;
      }),
    );
    const source = createTokenSource({ clientId: "c", storage, request });
    const exchange = source.exchangeCode("code", "verifier");

    source.cancelPending();
    finish?.({ access_token: "late", refresh_token: "late-refresh", expires_in: 3600 });

    await expect(exchange).rejects.toMatchObject({ kind: "unknown" });
    expect(storage.current).toBeNull();
    expect(source.current()).toBeNull();
  });
});

describe("a token service that is limiting or down", () => {
  const failing = (status: number, headers?: Record<string, string>) => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status, headers }));
    vi.stubGlobal("fetch", fetchImpl);
    return fetchImpl;

  };

  it.each([429, 500, 503])("treats %i as an outage and keeps the saved session", async (status) => {
    failing(status, { "Retry-After": "20" });
    const storage = memoryStorage("saved");
    const source = createTokenSource({ clientId: "c", storage });

    await expect(source.restore()).rejects.toMatchObject({
      kind: "network",
      retryAfterMs: 20_000,
      message: expect.stringContaining("saved session is kept"),
    });
    expect(storage.current).toBe("saved");
    vi.unstubAllGlobals();
  });

  it("sends nothing more until Retry-After has passed", async () => {
    let time = 0;
    const request = vi.fn(async () => {
      throw new AuthError("busy", "network", 20_000);
    });
    const restored = createTokenSource({
      clientId: "c",
      storage: memoryStorage("saved"),
      request,
      now: () => time,
    });
    await expect(restored.restore()).rejects.toThrow("busy");
    await expect(restored.restore()).rejects.toThrow("busy");
    expect(request).toHaveBeenCalledTimes(1);

    time = 20_000;

    await expect(restored.restore()).rejects.toThrow("busy");
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("what a grant is allowed to do", () => {
  it("asks for the permission that saving a song needs", () => {
    expect(SCOPES).toContain(LIBRARY_MODIFY_SCOPE);
    const url = new URL(
      buildAuthorizeUrl({ clientId: "c", state: STATE, challenge: "ch" }),
    );
    expect(url.searchParams.get("scope")?.split(" ")).toContain(LIBRARY_MODIFY_SCOPE);
  });

  it("keeps the scopes Spotify says it granted, not the ones it was asked for", () => {
    const tokens = readTokenResponse({
      access_token: "a",
      refresh_token: "r",
      expires_in: 3600,
      scope: "streaming user-library-read",
    });
    expect(tokens.scopes).toEqual(["streaming", "user-library-read"]);
    // The permission was asked for and refused: the heart has to know that.
    expect(canModifyLibrary(tokens)).toBe(false);
  });

  it("says yes only when the grant actually carries the permission", () => {
    const tokens = readTokenResponse({
      access_token: "a",
      refresh_token: "r",
      expires_in: 3600,
      scope: `streaming ${LIBRARY_MODIFY_SCOPE}`,
    });
    expect(canModifyLibrary(tokens)).toBe(true);
  });

  it("assumes nothing when Spotify does not say which scopes were granted", () => {
    const tokens = readTokenResponse({ access_token: "a", refresh_token: "r", expires_in: 3600 });
    expect(tokens.scopes).toBeUndefined();
    expect(canModifyLibrary(tokens)).toBe(false);
  });

  it("carries the scopes through a refresh that does not repeat them", () => {
    // A refresh response only carries `scope` when the grant changed, so an absent
    // one means the same grant, not an empty one.
    const tokens = readTokenResponse(
      { access_token: "b", expires_in: 3600 },
      "r",
      Date.now(),
      ["streaming", LIBRARY_MODIFY_SCOPE],
    );
    expect(tokens.scopes).toEqual(["streaming", LIBRARY_MODIFY_SCOPE]);
    expect(canModifyLibrary(tokens)).toBe(true);
  });

  it("answers for the session, so the interface can draw the difference", async () => {
    const request = vi.fn(async () => ({
      access_token: "a",
      refresh_token: "r",
      expires_in: 3600,
      scope: `streaming ${LIBRARY_MODIFY_SCOPE}`,
    }));
    const source = createTokenSource({
      clientId: "c",
      storage: memoryStorage(null),
      request,
      now: () => 0,
    });
    expect(source.canModifyLibrary()).toBe(false);
    await source.exchangeCode("code", "verifier");
    expect(source.canModifyLibrary()).toBe(true);
  });
});
