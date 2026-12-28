/**
 * The bookkeeping behind "a picture that did not load is the same as no picture".
 *
 * Kept out of the components because it is the part with a rule in it, and because the deck's
 * artwork is an SVG image whose failure has to be remembered by URL rather than by element.
 */

/** The URLs that failed, with the newest last and no repeats. */
export function markFailed(failed: readonly string[], url: string): string[] {
  return failed.includes(url) ? [...failed] : [...failed, url];
}

/** Did this URL already fail? */
export function hasFailed(failed: readonly string[], url: string | undefined): boolean {
  return url !== undefined && failed.includes(url);
}

/**
 * The covers worth drawing, newest last. A URL that failed is dropped, and a previous cover is
 * only drawn while the current track has one of its own: the same rule the deck already followed
 * before anything could fail.
 */
export function drawableCovers(
  covers: readonly (string | undefined)[],
  failed: readonly string[],
  current: string | undefined,
): string[] {
  return covers.filter(
    (url): url is string => Boolean(url) && !hasFailed(failed, url) && (url === current || Boolean(current)),
  );
}
