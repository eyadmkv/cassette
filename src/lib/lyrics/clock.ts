/**
 * The clock the lyrics panel runs on.
 *
 * The provider reports a position about once a second, which is too coarse to move a
 * highlight smoothly. These helpers take the anchor the provider already keeps (a
 * position, the moment it was taken and the speed) and work out where the song is now,
 * which line is being sung, and which line the panel should already be moving to.
 */

/** Where the song was, when that was measured, and how fast it is moving. */
export type LyricAnchor = { positionMs: number; atMs: number; speed: number };

/** A jump this large between two samples is a seek, not drift. */
export const SEEK_JUMP_MS = 500;

/** How far ahead the panel looks for the line it should already be moving to. */
export const FOLLOW_LEAD_MS = 400;

/** Where the song is at `nowMs`, clamped to the track. */
export function positionAt(anchor: LyricAnchor, nowMs: number, durationMs: number): number {
  const elapsed = Math.max(0, nowMs - anchor.atMs);
  const position = anchor.positionMs + elapsed * Math.max(0, anchor.speed);
  return durationMs > 0 ? Math.min(position, durationMs) : Math.max(0, position);
}

/** The last line whose start is at or before the position, or -1 before the first one. */
export function activeLineIndex(starts: readonly number[], positionMs: number): number {
  let low = 0;
  let high = starts.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= positionMs) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/**
 * The line the panel should be showing by now. Reactive scrolling arrives after the line
 * lights up, which is what makes a lyric panel look like it is chasing the music, so the
 * panel moves to the next line while the current one is still being sung.
 */
export function followIndex(
  starts: readonly number[],
  positionMs: number,
  leadMs = FOLLOW_LEAD_MS,
): number {
  const active = activeLineIndex(starts, positionMs);
  const next = active + 1;
  if (next < starts.length && starts[next] - positionMs <= leadMs) return next;
  return active;
}

/** True when the position moved far enough to be a seek rather than the clock running on. */
export function isSeek(previousMs: number, nextMs: number): boolean {
  return Math.abs(nextMs - previousMs) > SEEK_JUMP_MS;
}

/** How far into a timed word the song is, from 0 to 1. */
export function wordProgress(word: { startMs: number; endMs: number }, positionMs: number): number {
  if (word.endMs <= word.startMs) return positionMs >= word.startMs ? 1 : 0;
  return Math.max(0, Math.min(1, (positionMs - word.startMs) / (word.endMs - word.startMs)));
}
