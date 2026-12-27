/** Why an Explore list could not load, and what the person can do about it. */
import { SpotifyApiError } from "./spotify/api";

export type Notice = { message: string; settings: boolean; retry: boolean };

export function explain(error: unknown, what: string, scope: string): Notice {
  const kind = error instanceof SpotifyApiError ? error.kind : "unknown";
  if (kind === "permission") {
    return {
      message: `Cassette does not have permission to read your ${what} (${scope}). In Settings, disconnect, connect again and approve the request.`,
      settings: true,
      retry: false,
    };
  }
  const reason = error instanceof Error ? error.message : "Spotify gave no reason.";
  return {

    message: `Your ${what} could not be loaded. ${reason}`,
    settings: kind === "auth",
    retry: kind !== "auth",
  };
}
