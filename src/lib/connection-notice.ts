/**
 * What a screen says when Spotify refuses because of the connection.
 *
 * The heading has to be true of both causes behind an auth refusal: no sign-in at all, and an
 * account that is signed in without Premium. The provider's own words sit underneath and name
 * whichever it is; this only supplies them when the provider sent none.
 */

import { SpotifyApiError } from "./spotify/api";

export type ConnectionNotice = { heading: string; detail: string };

/**
 * The one question every screen asks about a failure: was this the connection?
 *
 * It is the provider's own discriminator, kept in one place. A second vocabulary for the same
 * fact is how the connection notice gets missed on a screen that already answers it.
 */
export function isConnectionProblem(error: unknown): boolean {
  return error instanceof SpotifyApiError && (error.kind === "auth" || error.kind === "premium");
}

export const CONNECTION_FALLBACK =
  "Settings shows the connection and how to start it again. Everything else in the app keeps working; only Spotify's catalogue is out of reach.";

export function connectionNotice(providerMessage?: string | null): ConnectionNotice {
  const detail = (providerMessage ?? "").trim();
  return {
    heading: "Spotify is out of reach right now",
    // An auth refusal with no message is the common case, and the fallback does the whole job.
    detail: detail || CONNECTION_FALLBACK,
  };
}
