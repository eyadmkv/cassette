// Development-only Spotify connection (PKCE, no secret, token kept in memory).
// Playback controls an open Spotify app (Spotify Connect); Premium is required.
import type { PlaybackProvider, PlaybackSnapshot, Repeat, Track } from "./playback-provider";
import type { Library, Shelf } from "./library";

// A Client ID is public. It is the only value stored; never ask for a secret.
export const getClientId = () => {
  try {
    const saved = localStorage.getItem("spotifyClientId");
    if (saved) return saved;
  } catch { /* storage unavailable */ }
  return (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) ?? "";
};
export const setClientId = (id: string) => localStorage.setItem("spotifyClientId", id);
export const redirect = "http://127.0.0.1:1420/";
const scope = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-recently-played user-top-read user-library-read user-follow-read playlist-read-private playlist-read-collaborative";
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));

export const rightOrigin = location.origin + "/" === redirect;

export async function login() {
  const verifier = random();
  const state = random();
  sessionStorage.setItem("pkce", JSON.stringify({ verifier, state }));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  location.assign("https://accounts.spotify.com/authorize?" + new URLSearchParams({
    client_id: getClientId(), response_type: "code", redirect_uri: redirect, scope, state,
    code_challenge_method: "S256", code_challenge: b64(new Uint8Array(hash)),
  }));
}

async function exchange(): Promise<string | null> {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const saved = JSON.parse(sessionStorage.getItem("pkce") ?? "null");
  if (params.size) history.replaceState(null, "", "/");
  if (!code || !saved || params.get("state") !== saved.state) return null;
  sessionStorage.removeItem("pkce");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: getClientId(), grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: saved.verifier }),
  });
  if (!res.ok) throw new Error("Spotify sign-in failed. Try connecting again.");
  return (await res.json()).access_token;
}
export const session = exchange(); // module-level so it runs once

/* eslint-disable @typescript-eslint/no-explicit-any -- remote payloads are mapped below */
const toTrack = (t: any, album = t.album): Track => ({
  id: t.uri, title: t.name, artist: t.artists.map((a: any) => a.name).join(", "),
  album: album?.name ?? "", artworkUrl: album?.images?.[0]?.url, durationMs: t.duration_ms,
});

export function createSpotify(token: string, onError: (message: string) => void) {
  // Web Playback SDK: makes Cassette a Spotify Connect device, so the Spotify app can stay closed.
  let deviceId = "";
  let sdk: any;
  const w = window as any;
  w.onSpotifyWebPlaybackSDKReady = () => {
    sdk = new w.Spotify.Player({ name: "Cassette", getOAuthToken: (cb: (t: string) => void) => cb(token), volume: 0.8 });
    sdk.addListener("ready", (d: { device_id: string }) => { deviceId = d.device_id; });
    sdk.addListener("not_ready", () => { deviceId = ""; });
    for (const type of ["initialization_error", "authentication_error", "account_error", "playback_error"]) {
      sdk.addListener(type, (e: { message: string }) => onError(`Cassette’s own player failed: ${e.message}`));
    }
    void sdk.connect();
  };
  const script = document.createElement("script");
  script.src = "https://sdk.scdn.co/spotify-player.js";
  script.onerror = () => onError("Couldn’t load Spotify’s player. Check your connection.");
  document.head.append(script);

  async function api(path: string, method = "GET", body?: unknown): Promise<any> {
    const res = await fetch("https://api.spotify.com/v1" + path, {
      method, headers: { Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const message = res.status === 401 ? "Your Spotify session expired. Connect again."
        : res.status === 404 && path.startsWith("/me/player") ? "Cassette’s player isn’t ready yet. Wait a few seconds and try again."
        : res.status === 403 ? "Spotify refused this. Check Premium, and that you own or collaborate on the playlist."
        : res.status === 429 ? "Spotify is limiting requests. Wait a moment." : `Spotify error ${res.status}.`;
      onError(message);
      throw new Error(message);
    }
    const text = await res.text();
    return text && res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null;
  }

  // First 50 results per list; paging is not implemented.
  const library: Library = {
    async playlists() {
      const data = await api("/me/playlists?limit=50");
      return data.items.filter(Boolean).map((p: any): Shelf => ({
        id: p.id, name: p.name, image: p.images?.[0]?.url,
        load: async () => (await api(`/playlists/${p.id}/items?limit=50`)).items
          .map((x: any) => x.item).filter((t: any) => t?.type === "track").map((t: any) => toTrack(t)),
      }));
    },
    async artists() {
      const data = await api("/me/following?type=artist&limit=50");
      return data.artists.items.map((a: any): Shelf => ({
        id: a.id, name: a.name, image: a.images?.[0]?.url,
        load: async () => (await api(`/search?type=track&limit=10&q=${encodeURIComponent(`artist:"${a.name}"`)}`)).tracks.items.map((t: any) => toTrack(t)),
      }));
    },
    liked: async () => (await api("/me/tracks?limit=50")).items.map((x: any) => toTrack(x.track)),
    top: async () => (await api("/me/top/tracks?limit=20")).items.map((t: any) => toTrack(t)),
    recent: async () => (await api("/me/player/recently-played?limit=20")).items.map((x: any) => toTrack(x.track)),
    search: async (q) => q.trim() ? (await api(`/search?type=track&limit=10&q=${encodeURIComponent(q)}`)).tracks.items.map((t: any) => toTrack(t)) : [],
  };

  let state: PlaybackSnapshot = { connected: true, playing: false, track: null, progressMs: 0, volume: 1, shuffle: false, repeat: "off" };
  const listeners = new Set<(s: PlaybackSnapshot) => void>();
  let timer: number | undefined;
  const refresh = async () => {
    const p = await api("/me/player");
    state = { ...state, playing: Boolean(p?.is_playing), progressMs: p?.progress_ms ?? 0, shuffle: Boolean(p?.shuffle_state),
      repeat: ({ context: "all", track: "one" } as Record<string, Repeat>)[p?.repeat_state] ?? "off",
      // Keep the last tape in the deck when no device is active.
      track: p?.item?.type === "track" ? toTrack(p.item) : p ? null : state.track };
    listeners.forEach((l) => l(state));
  };
  const command = async (path: string, method = "PUT", body?: unknown) => {
    if (path === "/play") {
      void sdk?.activateElement();
      const current = await api("/me/player");
      if (!current?.device && deviceId) {
        path += `?device_id=${deviceId}`;
        if (!body && state.track) body = { uris: [state.track.id], position_ms: state.progressMs };
      }
    }
    await api("/me/player" + path, method, body);
    window.setTimeout(() => void refresh(), 500);
  };

  const provider: PlaybackProvider = {
    connect: login,
    disconnect: async () => location.assign("/"),
    getSnapshot: async () => state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      void refresh();
      timer ??= window.setInterval(() => void refresh(), 3000);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) { window.clearInterval(timer); timer = undefined; }
      };
    },
    play: () => command("/play"),
    pause: () => command("/pause"),
    next: () => command("/next", "POST"),
    previous: () => command("/previous", "POST"),
    seek: (ms) => command(`/seek?position_ms=${Math.round(ms)}`),
    setVolume: (v) => command(`/volume?volume_percent=${Math.round(v * 100)}`),
    playTrack: (id, list = []) => command("/play", "PUT", { uris: list.length ? list.slice(list.findIndex((t) => t.id === id)).map((t) => t.id) : [id] }),
    enqueue: (id) => void command(`/queue?uri=${encodeURIComponent(id)}`, "POST"),
    toggleShuffle: () => void command(`/shuffle?state=${!state.shuffle}`),
    cycleRepeat: () => void command(`/repeat?state=${state.repeat === "off" ? "context" : state.repeat === "all" ? "track" : "off"}`),
  };
  return { provider, library };
}
