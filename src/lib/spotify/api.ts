/**
 * One Spotify Web API client for the whole app.
 *
 * It owns token use, one retry after a 401 (a refresh may have happened while the
 * request was in flight), one short retry after a 429, and the translation of
 * HTTP status codes into the states the interface can actually explain.
 */

export type ApiErrorKind =
  | "auth"
  | "premium"
  | "device"
  | "rate-limit"
  | "network"
  | "not-found"
  | "unknown";

export class SpotifyApiError extends Error {
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "SpotifyApiError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const API_BASE = "https://api.spotify.com/v1";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
}) {
  const doFetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const baseUrl = options.baseUrl ?? API_BASE;

  const send = async (
    path: string,
    init: RequestInit,
    forceToken: boolean,
  ): Promise<Response> => {
    let token: string;
    try {
      token = await options.getToken(forceToken);
    } catch (error) {
      throw error instanceof Error
        ? error
        : new SpotifyApiError("Cassette could not get a Spotify token.", "auth");
    }
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body) headers.set("Content-Type", "application/json");
    try {
      return await doFetch(baseUrl + path, { ...init, headers });
    } catch {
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

  const failure = (response: Response, path: string): SpotifyApiError => {
    if (response.status === 401) {
      return new SpotifyApiError(
        "Your Spotify session has expired. Connect again in Settings.",
        "auth",
        401,
      );
    }
    if (response.status === 403) {
      return new SpotifyApiError(
        "Spotify refused this. Playback needs Spotify Premium, and some items cannot be played by other apps.",
        "premium",
        403,
      );
    }
    if (response.status === 404 && path.startsWith("/me/player")) {
      return new SpotifyApiError(
        "Cassette's player is not the active Spotify device yet. Give it a moment and try again.",
        "device",
        404,
      );
    }
    if (response.status === 404) {
      return new SpotifyApiError("Spotify could not find that item.", "not-found", 404);
    }
    if (response.status === 429) {
      const header = Number(response.headers.get("Retry-After") ?? "1");
      const seconds = Number.isFinite(header) && header > 0 ? header : 1;
      return new SpotifyApiError(
        `Spotify is limiting requests. Try again in ${Math.ceil(seconds)} second${seconds === 1 ? "" : "s"}.`,
        "rate-limit",
        429,
        seconds * 1000,
      );
    }
    return new SpotifyApiError(
      `Spotify returned an unexpected error (${response.status}).`,
      "unknown",
      response.status,
    );
  };

  const request = async (
    path: string,
    init: RequestInit = {},
    attempt = 0,
    refreshed = false,
  ): Promise<unknown> => {
    const response = await send(path, init, refreshed);
    if (response.ok) return parse(response);

    const error = failure(response, path);
    if (response.status === 401 && attempt === 0) {
      return request(path, init, 1, true);
    }
    // A rate limit says nothing about the token, so the retry must not refresh it.
    if (error.kind === "rate-limit" && attempt === 0 && (error.retryAfterMs ?? 0) <= 3000) {
      await sleep(error.retryAfterMs ?? 1000);
      return request(path, init, 1, false);
    }
    throw error;
  };

  return {
    get: (path: string) => request(path),
    put: (path: string, body?: unknown) =>
      request(path, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) }),
    post: (path: string, body?: unknown) =>
      request(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }),
    delete: (path: string) => request(path, { method: "DELETE" }),
  };
}

export type Api = ReturnType<typeof createApi>;
