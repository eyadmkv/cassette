import { describe, expect, it, vi } from "vitest";
import {
  AuthError,
  buildAuthorizeUrl,
  createTokenSource,
  isExpired,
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

  it("reports a refusal from Spotify instead of silently doing nothing", () => {
    const result = parseCallback("error=access_denied&error_description=User%20refused", STATE);
    expect(result).toMatchObject({ kind: "error", error: "access_denied" });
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
});
