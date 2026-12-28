/** Why an Explore list could not load, and what the person can do about it. */
import { connectionNotice } from "./connection-notice";
import { SpotifyApiError } from "./spotify/api";

export type Notice = {
  message: string;
  settings: boolean;
  retry: boolean;
  /** A connection problem: the shared notice renders it, not this screen. */
  connection?: boolean;
};

export function explain(error: unknown, what: string, scope: string): Notice {
  const kind = error instanceof SpotifyApiError ? error.kind : "unknown";
  if (kind === "permission") {
    return {
      message: `Cassette does not have permission to read your ${what} (${scope}). In Settings, disconnect, connect again and approve the request.`,
      settings: true,
      retry: false,
    };
  }
  const reason = error instanceof Error ? error.message : "";
  if (kind === "auth" || kind === "premium") {
    // The same voice Search and every other screen uses for a connection problem.
    const notice = connectionNotice(reason);
    // The heading comes from the shared notice; this carries the detail for it to print.
    return { message: notice.detail, settings: true, retry: false, connection: true };
  }
  const why = reason || "Spotify gave no reason.";
  return {

    // Auth and Premium left above, so what is left is not a connection problem: retrying is
    // the honest offer and Settings would send a person to fix a working connection.
    message: `Your ${what} could not be loaded. ${why}`,
    settings: false,
    retry: true,
  };
}
