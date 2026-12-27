// The only place that talks to the native layer. Keeping every `invoke` in one
// file means the IPC surface can be read in a single screen and the rest of the
// frontend stays free of Tauri specifics.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** True inside the Tauri window. A plain browser preview has no native layer. */
export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function secureGet(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("secure_get");
}

export async function secureSet(value: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("secure_set", { value });
}

export async function secureClear(): Promise<void> {
  if (!isTauri()) return;
  await invoke("secure_clear");
}

export async function openExternal(url: string): Promise<void> {
  await invoke("open_external", { url });
}

export async function oauthStart(portHint: number): Promise<number> {
  return invoke<number>("oauth_start", { portHint });
}


export async function oauthCancel(): Promise<void> {
  if (!isTauri()) return;
  await invoke("oauth_cancel");
}

export function onOauthCallback(handler: (query: string) => void): Promise<UnlistenFn> {
  return listen<string>("oauth://callback", (event) => handler(event.payload));
}

export function onOauthError(handler: (message: string) => void): Promise<UnlistenFn> {
  return listen<string>("oauth://error", (event) => handler(event.payload));
}

export async function probeTarget(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>("probe_target");
}

export async function probeResult(payload: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("probe_result", { payload });
}

export type SoloistStatePayload = {
  endpointValidated?: boolean;
  connection?: string;
  activeDevice?: { name?: string; isLocal?: boolean } | null;
  pending?: boolean;
  downloading?: boolean;
  playing?: boolean;
  track?: {
    id?: string;

    title?: string;
    artist?: string;
    album?: string;
    albumId?: string;
    artworkUrl?: string;
    durationMs?: number;
  } | null;
  positionMs?: number;
  positionTimestampMs?: number | null;
  positionSpeed?: number;
  durationMs?: number;
  volume?: number;
  shuffle?: boolean;
  repeat?: string;
  message?: string;
};

export type RecordedBuild = {
  version?: string;
  buildDate?: string;
  daysRemaining?: number;
  expired?: boolean;
};

export async function soloistIsConfigured(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>("soloist_is_configured");
}

export async function soloistGetState(): Promise<SoloistStatePayload> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  return invoke<SoloistStatePayload>("soloist_get_state");
}

export async function soloistStart(): Promise<void> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  await invoke("soloist_start");
}


export async function soloistStop(): Promise<void> {
  if (!isTauri()) return;
  await invoke("soloist_stop");
}

export async function soloistSend(operation: Record<string, unknown>): Promise<void> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  await invoke("soloist_send", { operation });
}

/**
 * Download Spotify's current Soloist build.
 *
 * `force` replaces a build that is already installed, which is what a person
 * pressing Download wants when the installed one is expired or broken. Without
 * it the download is skipped and the button reads as done.
 */
export async function soloistInstall(force = false): Promise<string> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  return invoke<string>("soloist_install", { force });
}

/** Save the Soloist API key. It is never read back into the interface. */
export async function soloistKeySet(value: string): Promise<void> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  await invoke("soloist_key_set", { value });
}

export async function soloistKeyClear(): Promise<void> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  await invoke("soloist_key_clear");
}

export type ManualKeyInfo = {
  command: string;
  dataDir: string;
  executable: string;
  manual: boolean;
};

export async function soloistManualKeyInfo(): Promise<ManualKeyInfo> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  return invoke<ManualKeyInfo>("soloist_manual_key_info");
}

export async function soloistUseExistingKey(manual: boolean): Promise<void> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  await invoke("soloist_use_existing_key", { manual });
}

export async function soloistExecutablePathSet(path: string | null): Promise<void> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  await invoke("soloist_executable_path_set", { path });
}

export async function soloistResolveExecutable(): Promise<string> {
  if (!isTauri()) throw new Error("The native Soloist service is unavailable.");
  return invoke<string>("soloist_resolve_executable", { configuredPath: null });
}

export async function soloistBuildInfo(): Promise<RecordedBuild | null> {
  if (!isTauri()) return null;
  return invoke<RecordedBuild | null>("soloist_build_info");
}

/** Ask Windows for the Soloist executable the user wants Cassette to run. */
export async function chooseSoloistExecutable(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: false,
    directory: false,
    title: "Choose soloist.exe",
    filters: [{ name: "Soloist", extensions: ["exe"] }],
  });
  return typeof picked === "string" ? picked : null;
}

export function onSoloistState(
  handler: (snapshot: SoloistStatePayload) => void,
): Promise<UnlistenFn> {
  return listen<SoloistStatePayload>("soloist://state", (event) => handler(event.payload));
}

export type LyricsProvider =
  | "lrc.red"
  | "BiniLyrics"
  | "BetterLyrics"
  | "BetterLyrics Portato"
  | "LyricsPlus"
  | "Unison"
  | "LRCLIB";

export type LyricsProviderResult = {
  source: string;
  sourceHref: string;
  format: string;
  lyrics: string;
  title?: string | null;
  artist?: string | null;
  durationSeconds?: number | null;
  isrc?: string | null;
  submitterName?: string | null;
  submitterHref?: string | null;
  videoId?: string | null;
};

export async function fetchLyricsProvider(
  provider: LyricsProvider,
  track: { title: string; artist: string; album: string; durationMs: number; isrc?: string },
): Promise<LyricsProviderResult | null> {
  if (!isTauri()) return null;
  return invoke<LyricsProviderResult | null>("fetch_lyrics_provider", {
    provider,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    isrc: track.isrc ?? null,
  });
}

/** Hand Discord what should be showing, or null to clear it. */
export async function discordPresenceSet(activity: Record<string, unknown> | null): Promise<void> {
  if (!isTauri()) return;
  await invoke("discord_presence_set", { activity });
}

/** An image the archive types as Spine or Back. */
export type SpineCandidate = { url: string; types: string[] };

/**
 * Ask the native client so MusicBrainz receives Cassette's real User-Agent. It
 * rejects with `{ message, retryAfterMs }`.
 */
export async function findCoverArtSpine(title: string, artist: string): Promise<SpineCandidate[]> {
  if (!isTauri()) return [];
  return invoke<SpineCandidate[]>("find_cover_art_spine", { title, artist });
}
