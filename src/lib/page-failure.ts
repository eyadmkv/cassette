import { isConnectionProblem } from "./connection-notice";

/**
 * A failed load, in the two parts a screen needs: what to say, and whether the reason was the
 * connection. Collections used to keep only the sentence, which is why a lapsed token read as a
 * generic error.
 */
export type PageFailure = { message: string; connection: boolean };

export function pageFailure(error: unknown, fallback = "Could not load this collection."): PageFailure {
  const message = error instanceof Error && error.message ? error.message : fallback;
  return { message, connection: isConnectionProblem(error) };
}
