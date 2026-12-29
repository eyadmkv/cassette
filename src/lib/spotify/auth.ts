/**
 * Spotify authorisation for a packaged desktop app.
 *
 * Authorization Code with PKCE, no client secret anywhere. The browser is opened
 * by the native layer, Spotify redirects to a loopback listener on this machine,
 * and the refresh token is handed to Windows credential storage. Only the
 * short-lived access token is kept in memory.
 *
 * The redirect URI the user registers is http://127.0.0.1:8899/callback. Spotify
 * accepts any loopback port for a PKCE request as long as the path matches, so a
 * busy port is not a failure; the port only has to match in the Dashboard when
 * the user registers it.
 */

import { readRetryAfter } from "./api";

export const REDIRECT_HOST = "127.0.0.1";
export const REDIRECT_PORT = 8899;
export const REDIRECT_PATH = "/callback";

/**
 * Only the scopes the shipped interface uses. Adding one here changes what the
 * user is asked to approve, so each line names the feature that needs it.
 */
export const SCOPES = [
  "streaming", // Web Playback SDK audio
  "user-read-playback-state", // read what is playing, and the device list
  "user-modify-playback-state", // play, pause, skip, seek, volume, queue
  "user-read-recently-played", // Explore: recently played
  "user-top-read", // Explore: heavy rotation
  "user-library-read", // Library: saved tracks and albums
  "user-library-modify", // Liked songs: save a song, and take one back
  "user-follow-read", // Library: followed artists

  "playlist-read-private", // private playlists
  "playlist-read-collaborative", // collaborative playlists
] as const;

export const redirectUri = (port: number = REDIRECT_PORT): string =>
  `http://${REDIRECT_HOST}:${port}${REDIRECT_PATH}`;

export const AUTHORIZE_ENDPOINT = "https://accounts.spotify.com/authorize";
export const TOKEN_ENDPOINT = "https://accounts.spotify.com/api/token";

export type Tokens = {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  /**
   * The scopes Spotify says this grant actually carries, which is not always the
   * list asked for: a person can untick one on the consent screen, and a grant
   * made before a scope was added simply does not have it until they sign in
   * again. Undefined means Spotify did not say, so nothing is assumed.
   */
  scopes?: string[];
};

/** The one scope that lets Cassette change a library rather than read it. */
export const LIBRARY_MODIFY_SCOPE = "user-library-modify";

export const hasScope = (tokens: Tokens | null, scope: string): boolean =>
  Boolean(tokens?.scopes?.includes(scope));

/**
 * Whether this grant can save a song. False is a normal state, not a failure: the
 * interface draws a heart it cannot press rather than an error.
 */
export const canModifyLibrary = (tokens: Tokens | null): boolean =>
  hasScope(tokens, LIBRARY_MODIFY_SCOPE);

export class AuthError extends Error {
  constructor(
    message: string,
    readonly kind: "denied" | "state" | "expired" | "network" | "config" | "unknown",
    /** Set when Spotify's token service asked for a wait, or is failing. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

const base64url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const randomString = (byteLength = 48): string =>
  base64url(crypto.getRandomValues(new Uint8Array(byteLength)));

export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export function buildAuthorizeUrl(options: {
  clientId: string;
  state: string;
  challenge: string;
  redirect?: string;
}): string {
  const params = new URLSearchParams({
    client_id: options.clientId,
    response_type: "code",
    redirect_uri: options.redirect ?? redirectUri(),
    scope: SCOPES.join(" "),
    state: options.state,
    code_challenge_method: "S256",
    code_challenge: options.challenge,
  });
  return `${AUTHORIZE_ENDPOINT}?${params.toString()}`;
}

export type CallbackResult =
  | { kind: "code"; code: string; state: string }
  | { kind: "error"; error: string; description?: string }

  | { kind: "ignored" };

/**
 * Interpret what Spotify sent back. A callback whose state does not match the one
 * this app generated is rejected rather than reported as a failure, because a
 * mismatch means the response belongs to another request.
 */
export function parseCallback(query: string, expectedState: string): CallbackResult {
  const params = new URLSearchParams(query);
  const state = params.get("state");
  if (!state) return { kind: "ignored" };
  if (state !== expectedState) {
    throw new AuthError(
      "Spotify's reply did not match this sign-in attempt, so Cassette ignored it. Try connecting again.",
      "state",
    );
  }
  const error = params.get("error");
  if (error) {
    return { kind: "error", error, description: params.get("error_description") ?? undefined };
  }
  const code = params.get("code");
  if (!code) return { kind: "ignored" };
  return { kind: "code", code, state };
}

export const isExpired = (tokens: Tokens, now: number, skewMs = 60_000): boolean =>
  tokens.expiresAt - skewMs <= now;

type RawTokenResponse = {
  access_token?: unknown;
  refresh_token?: unknown;

  expires_in?: unknown;
  /** Space separated, as Spotify sends it. Absent on a refresh that changed nothing. */
  scope?: unknown;
  error?: unknown;
  error_description?: unknown;
};

export function readTokenResponse(
  raw: unknown,
  previousRefresh?: string,
  nowMs: number = Date.now(),
  previousScopes?: string[],
): Tokens {
  const body = (raw ?? {}) as RawTokenResponse;
  const accessToken = typeof body.access_token === "string" ? body.access_token : undefined;
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : undefined;
  if (!accessToken || !expiresIn) {
    // A dead refresh token is a normal end of session, not a mystery failure: it
    // has to clear the stored credential so the app can ask for a new sign-in.
    if (body.error === "invalid_grant") {
      throw new AuthError(
        "Your Spotify session is no longer valid. Connect again in Settings.",
        "expired",
      );
    }
    const detail =
      typeof body.error_description === "string"
        ? body.error_description
        : typeof body.error === "string"
          ? body.error
          : "Spotify did not return a session.";
    throw new AuthError(detail, "unknown");
  }
  const refreshToken =
    typeof body.refresh_token === "string" ? body.refresh_token : previousRefresh;

  if (!refreshToken) {
    throw new AuthError(
      "Spotify did not return a refresh token. Remove Cassette's access in your Spotify account and connect again.",
      "unknown",
    );
  }
  // A refresh response only carries `scope` when the grant changed, so an absent
  // one means the scopes are the ones already held, not that there are none.
  const granted =
    typeof body.scope === "string"
      ? body.scope.split(/\s+/).filter(Boolean)
      : previousScopes;
  return {
    accessToken,
    refreshToken,
    expiresAt: nowMs + expiresIn * 1000,
    ...(granted ? { scopes: granted } : {}),
  };
}

export type TokenRequest = (body: URLSearchParams) => Promise<unknown>;

export const postToTokenEndpoint: TokenRequest = async (body) => {
  let response: Response;
  try {
    response = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  } catch {
    throw new AuthError("Cassette could not reach Spotify. Check your connection.", "network");
  }
  const payload: unknown = await response.json().catch(() => null);
  // A limit or an outage says nothing about the session. Reporting it as a
  // refusal would send people to sign in again for no reason.
  if (response.status === 429 || response.status >= 500) {
    const seconds = readRetryAfter(response.headers.get("Retry-After"));
    throw new AuthError(
      `Spotify's sign-in service is not answering (${response.status}). Your saved session is kept. Try again in ${Math.ceil(seconds)} seconds; restarting Cassette also tries again.`,
      "network",
      seconds * 1000,
    );

  }
  if (!response.ok) {
    const code =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : "";
    if (code === "invalid_grant") {
      throw new AuthError(
        "Your Spotify session is no longer valid. Connect again in Settings.",
        "expired",
      );
    }
    throw new AuthError("Spotify refused the sign-in request. Try connecting again.", "unknown");
  }
  return payload;
};

export type TokenStorage = {
  load(): Promise<string | null>;
  save(refreshToken: string): Promise<void>;
  clear(): Promise<void>;
};

/**
 * Holds the session for the whole app. One refresh at a time: the Web Playback
 * SDK, the API client and the interface can all ask for a token while one
 * refresh is in flight, and they all get the same answer.
 */
export function createTokenSource(options: {
  clientId: string;
  storage: TokenStorage;
  request?: TokenRequest;

  now?: () => number;
}) {
  const request = options.request ?? postToTokenEndpoint;
  const now = options.now ?? (() => Date.now());
  let tokens: Tokens | null = null;
  let inFlight: Promise<Tokens> | null = null;
  let refreshToken: string | null = null;
  let epoch = 0;
  /** While the token service has asked for a wait, the same answer is given unsent. */
  let held: { until: number; error: AuthError } | null = null;
  let storageQueue: Promise<void> = Promise.resolve();

  const enqueueStorage = <T>(work: () => Promise<T>): Promise<T> => {
    const operation = storageQueue.then(work, work);
    storageQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  };

  const cancelled = () =>
    new AuthError("This Spotify sign-in attempt was cancelled. Connect again when you are ready.", "unknown");

  const persist = async (next: Tokens, expectedEpoch: number) => {
    if (expectedEpoch !== epoch) throw cancelled();
    if (next.refreshToken !== refreshToken) {
      await enqueueStorage(() => options.storage.save(next.refreshToken));
    }
    if (expectedEpoch !== epoch) throw cancelled();
    tokens = next;
    refreshToken = next.refreshToken;

  };

  const refresh = async (): Promise<Tokens> => {
    const requestEpoch = epoch;
    const currentRefreshToken = refreshToken;
    if (!currentRefreshToken) {
      throw new AuthError("Cassette is not connected to Spotify.", "expired");
    }
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: currentRefreshToken,
      client_id: options.clientId,
    });
    if (held && now() < held.until) throw held.error;
    try {
      const raw = await request(body);
      if (requestEpoch !== epoch || refreshToken !== currentRefreshToken) throw cancelled();
      const next = readTokenResponse(raw, currentRefreshToken, now(), tokens?.scopes);
      await persist(next, requestEpoch);
      return next;
    } catch (error) {
      if (error instanceof AuthError && error.retryAfterMs) {
        held = { until: now() + error.retryAfterMs, error };
      }
      if (
        error instanceof AuthError &&
        error.kind === "expired" &&
        requestEpoch === epoch &&
        refreshToken === currentRefreshToken
      ) {
        await enqueueStorage(() => options.storage.clear());
        if (requestEpoch === epoch && refreshToken === currentRefreshToken) {

          refreshToken = null;
          tokens = null;
        }
      }
      throw error;
    }
  };

  return {
    /**
     * Load a stored session without prompting the user. Returns false when there
     * is no session or Spotify has revoked it; an unreachable network is thrown
     * so the interface can say "offline" rather than "signed out".
     */
    async restore(): Promise<boolean> {
      const requestEpoch = epoch;
      const stored = await options.storage.load();
      if (requestEpoch !== epoch || !stored) return false;
      refreshToken = stored;
      try {
        await refresh();
        return requestEpoch === epoch;
      } catch (error) {
        if (requestEpoch !== epoch) return false;
        if (error instanceof AuthError && error.kind === "network") {
          refreshToken = null;
          tokens = null;
          throw error;
        }
        refreshToken = null;
        tokens = null;
        return false;

      }
    },

    /**
     * Trade the code for tokens. The redirect URI must be the exact string the
     * listener is on, because Spotify compares it with the one the authorize
     * request carried; the listener can land on another port when 8899 is busy.
     */
    async exchangeCode(code: string, verifier: string, redirect?: string): Promise<Tokens> {
      const requestEpoch = epoch;
      const raw = await request(
        new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirect ?? redirectUri(),
          client_id: options.clientId,
          code_verifier: verifier,
        }),
      );
      if (requestEpoch !== epoch) throw cancelled();
      const next = readTokenResponse(raw, undefined, now());
      await persist(next, requestEpoch);
      return next;
    },

    /** A usable access token. Refreshes first when it is about to expire. */
    async get(force = false): Promise<string> {
      if (tokens && !force && !isExpired(tokens, now())) return tokens.accessToken;
      if (!inFlight) {
        const pending = refresh().finally(() => {
          if (inFlight === pending) inFlight = null;
        });

        inFlight = pending;
      }
      const next = await inFlight;
      return next.accessToken;
    },

    current(): Tokens | null {
      return tokens;
    },

    /** What this grant can do, for an interface that has to draw the difference. */
    canModifyLibrary(): boolean {
      return canModifyLibrary(tokens);
    },

    /** Invalidate network operations already in flight without deleting a saved session. */
    cancelPending(): void {
      epoch += 1;
      inFlight = null;
    },

    async forget(): Promise<void> {
      epoch += 1;
      tokens = null;
      refreshToken = null;
      inFlight = null;
      await enqueueStorage(() => options.storage.clear());
    },
  };
}

export type TokenSource = ReturnType<typeof createTokenSource>;

/** The Client ID is public. It is not a secret and is not a token. */
const CLIENT_ID_KEY = "cassette.spotify.clientId";

export const clientIdPattern = /^[0-9a-f]{32}$/i;


export const getClientId = (): string => {
  try {
    return localStorage.getItem(CLIENT_ID_KEY) ?? "";
  } catch {
    return "";
  }
};

export const setClientId = (id: string): void => {
  try {
    localStorage.setItem(CLIENT_ID_KEY, id.trim());
  } catch {
    /* storage unavailable: the app still works for this session */
  }
};

export const clearClientId = (): void => {
  try {
    localStorage.removeItem(CLIENT_ID_KEY);
  } catch {
    /* nothing to do */
  }
};
