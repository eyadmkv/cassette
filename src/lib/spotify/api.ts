/**
 * One Spotify Web API client for the whole app.
 *
 * It owns token use, one retry after a 401 (a refresh may have happened while the
 * request was in flight), one short retry after a 429, and the translation of
 * HTTP status codes into the states the interface can actually explain.
 *
 * It also owns the rate-limit cooldown. A 429 is a fact about the whole app, not
 * about one call: every request sent while Spotify is still counting down spends
 * the little budget that is left. So a 429 parks this client until Retry-After has
 * passed, and a request made in the meantime fails at once without touching the
 * network, which is what stops a poll, a retry and a command from taking turns at
 * keeping the window closed.
 */

export type ApiErrorKind =
  | "auth"
  | "premium"
  | "device"
  | "rate-limit"
  | "network"
  | "not-found"
  | "permission"
  | "forbidden"
  | "unknown";

export class SpotifyApiError extends Error {
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly status?: number,
    readonly retryAfterMs?: number,

    readonly method?: string,
    readonly path?: string,
    readonly responseBody?: string,
  ) {
    super(message);
    this.name = "SpotifyApiError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const API_BASE = "https://api.spotify.com/v1";

const abortError = (): Error => {
  const error = new Error("The request was aborted.");
  error.name = "AbortError";
  return error;
};

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw signal.reason ?? abortError();
};

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    throwIfAborted(signal);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);

      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/**
 * Spotify does not always send Retry-After. The old fallback was one second, which
 * told people to retry inside a window that was still closed and then reported the
 * same limit again. Five seconds is the shortest wait worth asking for.
 */
export const DEFAULT_RETRY_AFTER_S = 5;

/** The longest wait the app will believe, so one bad header cannot park it for a day. */
export const MAX_RETRY_AFTER_S = 300;

/**
 * The player paths. A 404 on one of these means Spotify has not made Cassette the
 * active device; a 404 on any other path means Spotify does not have the item.
 * `/me/player/recently-played` is a read of the listening history, not a command to
 * the player, which is why this is a list and not a prefix match.
 */
const PLAYER_PATH =
  /^\/me\/player\/(play|pause|next|previous|seek|volume|queue|shuffle|repeat)(\?|$)/;

export const isPlayerPath = (path: string): boolean =>
  path === "/me/player" || PLAYER_PATH.test(path);

/** Read Retry-After as seconds: a number of seconds, an HTTP date, or the default. */
export const readRetryAfter = (raw: string | null, now: number = Date.now()): number => {
  if (raw === null || raw.trim() === "") return DEFAULT_RETRY_AFTER_S;
  const text = raw.trim();
  const seconds = Number(text);

  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, MAX_RETRY_AFTER_S);
  const at = Date.parse(text);
  if (Number.isFinite(at)) {
    const delta = (at - now) / 1000;
    if (delta > 0) return Math.min(delta, MAX_RETRY_AFTER_S);
  }
  return DEFAULT_RETRY_AFTER_S;
};

export const rateLimitMessage = (seconds: number): string => {
  const whole = Math.max(1, Math.ceil(seconds));
  return `Spotify is limiting requests. Try again in ${whole} second${whole === 1 ? "" : "s"}.`;
};

/** Used when a 5xx names its own wait; every request is held until then. */
export const unavailableMessage = (seconds: number): string => {
  const whole = Math.max(1, Math.ceil(seconds));
  return `Spotify is unavailable. Try again in ${whole} second${whole === 1 ? "" : "s"}.`;
};

export const query = (params: Record<string, string | number | undefined>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
};

export function createApi(options: {
  getToken: (force?: boolean) => Promise<string>;
  fetchImpl?: FetchLike;

  baseUrl?: string;
  now?: () => number;
}) {
  const doFetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl ?? API_BASE;
  const now = options.now ?? (() => Date.now());

  /** Epoch milliseconds until which this client sends nothing. */
  let limitedUntil = 0;
  /** The status that parked the client, so the wait is explained truthfully. */
  let limitedBy = 429;

  const park = (status: number, ms: number) => {
    if (now() + ms <= limitedUntil) return;
    limitedUntil = now() + ms;
    limitedBy = status;
  };

  const limitedForMs = () => Math.max(0, limitedUntil - now());

  const cooldownError = () => {
    const wait = limitedForMs();
    return limitedBy === 429
      ? new SpotifyApiError(rateLimitMessage(wait / 1000), "rate-limit", 429, wait)
      : new SpotifyApiError(unavailableMessage(wait / 1000), "unknown", limitedBy, wait);
  };

  const send = async (
    path: string,
    init: RequestInit,
    forceToken: boolean,
    bypassCooldown: boolean,

    signal?: AbortSignal,
  ): Promise<Response> => {
    throwIfAborted(signal);
    if (!bypassCooldown && limitedForMs() > 0) throw cooldownError();
    let token: string;
    try {
      token = await options.getToken(forceToken);
    } catch (error) {
      throw error instanceof Error
        ? error
        : new SpotifyApiError("Cassette could not get a Spotify token.", "auth");
    }
    throwIfAborted(signal);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body) headers.set("Content-Type", "application/json");
    try {
      return await doFetch(baseUrl + path, { ...init, headers, signal });
    } catch {
      if (signal?.aborted) throw signal.reason ?? abortError();
      throw new SpotifyApiError(
        "Cassette could not reach Spotify. Check your connection.",
        "network",
      );
    }
  };

  const parse = async (response: Response): Promise<unknown> => {
    if (response.status === 204) return null;
    const text = await response.text();
    if (!text) return null;
    try {

      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  };

  const failure = (
    response: Response,
    method: string,
    path: string,
    payload: unknown,
    responseBody: string,
  ): SpotifyApiError => {
    if (response.status === 401) {
      return new SpotifyApiError(
        "Your Spotify session has expired. Connect again in Settings.",
        "auth",
        401,
      );
    }
    if (response.status === 403) {
      const outer = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
      const detail = outer.error && typeof outer.error === "object"
        ? (outer.error as Record<string, unknown>)
        : outer;
      const reason = typeof detail.reason === "string" ? detail.reason : "";
      const message = typeof detail.message === "string" ? detail.message : "";
      const diagnostic = `${reason} ${message}`.toLowerCase();

      if (diagnostic.includes("scope") || diagnostic.includes("permission")) {
        return new SpotifyApiError(
          "Spotify denied this request because Cassette does not have the required permission. Reconnect in Settings and approve the requested access.",

          "permission",
          403,
        );
      }
      if (diagnostic.includes("premium") || reason.toLowerCase() === "premium_required") {
        return new SpotifyApiError(
          "Spotify Premium is required for this playback action on the account currently in use. Connect a Premium account in Settings.",
          "premium",
          403,
        );
      }
      return new SpotifyApiError(
        "Spotify denied this request. Check that the account can access this item and that the current Spotify access tier allows this endpoint.",
        "forbidden",
        403,
      );
    }
    if (response.status === 404 && isPlayerPath(path)) {
      return new SpotifyApiError(
        "Spotify has not made Cassette the active device yet. Press Play again, or choose Play here instead.",
        "device",
        404,
      );
    }
    if (response.status === 404) {
      return new SpotifyApiError(
        "Spotify could not find that item. It may have been removed; go back and choose another.",
        "not-found",
        404,
      );
    }
    if (response.status === 429) {

      const seconds = readRetryAfter(response.headers.get("Retry-After"), now());
      return new SpotifyApiError(rateLimitMessage(seconds), "rate-limit", 429, seconds * 1000);
    }
    const endpoint = `${method} ${path}`;
    const details = responseBody.trim() || "(empty response body)";
    const server = response.status >= 500;
    const header = response.headers.get("Retry-After");
    const seconds = server && header !== null ? readRetryAfter(header, now()) : undefined;
    const action =
      seconds !== undefined
        ? unavailableMessage(seconds)
        : server
          ? "Spotify is having trouble. Try again in a moment."
          : "Try again. If it keeps happening, report this message.";
    return new SpotifyApiError(
      `Spotify returned an unexpected error (${response.status}) at ${endpoint}: ${details} ${action}`,
      "unknown",
      response.status,
      seconds === undefined ? undefined : seconds * 1000,
      method,
      path,
      responseBody,
    );
  };

  const request = async (
    path: string,
    init: RequestInit = {},
    attempt = 0,
    refreshed = false,
    bypassCooldown = false,
    signal?: AbortSignal,

  ): Promise<unknown> => {
    throwIfAborted(signal);
    const response = await send(path, init, refreshed, bypassCooldown, signal);
    if (response.ok) {
      throwIfAborted(signal);
      return parse(response);
    }

    const errorText = await response.text().catch(() => "");
    throwIfAborted(signal);
    let errorPayload: unknown = null;
    if (errorText) {
      try {
        errorPayload = JSON.parse(errorText) as unknown;
      } catch {
        errorPayload = null;
      }
    }
    const error = failure(response, init.method ?? "GET", path, errorPayload, errorText);
    if (response.status === 401 && attempt === 0) {
      // A refresh may have happened while the request was in flight, so one retry is
      // worth making. It is still an ordinary request: if another call parked the client
      // on a rate limit in the meantime, it waits with everyone else instead of spending
      // the budget that is left.
      return request(path, init, 1, true, false, signal);
    }
    // A rate limit says nothing about the token, so the retry must not refresh it.
    // Only a wait short enough to be worth sitting through is retried here; a longer
    // one is parked on the client and reported with the wait Spotify actually gave.
    if (error.kind === "rate-limit" && attempt === 0 && (error.retryAfterMs ?? 0) <= 3000) {
      park(429, error.retryAfterMs ?? 0);
      await sleep(error.retryAfterMs ?? 1000, signal);
      return request(path, init, 1, false, true, signal);
    }
    // A 429, or a 5xx that carried Retry-After. Neither is sent again from here
    // beyond the one short rate-limit retry above.

    if (error.retryAfterMs !== undefined) park(error.status ?? 429, error.retryAfterMs);
    throw error;
  };

  return {
    get: (path: string, signal?: AbortSignal) => request(path, {}, 0, false, false, signal),
    put: (path: string, body?: unknown, signal?: AbortSignal) =>
      request(
        path,
        { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) },
        0,
        false,
        false,
        signal,
      ),
    post: (path: string, body?: unknown, signal?: AbortSignal) =>
      request(
        path,
        { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) },
        0,
        false,
        false,
        signal,
      ),
    delete: (path: string, signal?: AbortSignal) =>
      request(path, { method: "DELETE" }, 0, false, false, signal),
    /** How long this client is parked for. Zero when it is free to send. */
    limitedForMs,
  };
}

export type Api = ReturnType<typeof createApi>;
