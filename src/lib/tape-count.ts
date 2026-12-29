/**
 * The two numbers a paged collection has, and what the tape's label may say about them.
 *
 * A paged list knows how many rows it has loaded and, sometimes, how many the collection holds.
 * Printing the first as if it were the second is the lie this file exists to stop: the tape at
 * the head of Liked songs said "40 songs" while the collection held 812 and a "Load more" button
 * sat underneath it. When Spotify sends a total the label gives both numbers. When it does not,
 * a list that still has pages to read says so, rather than passing itself off as complete.
 */
export type TapeCount = {
  /** The rows loaded so far. */
  count: number;
  /** The size of the whole collection, or null when Spotify did not send one. */
  total: number | null;
  /** Whether the collection has more rows than are loaded. */
  more: boolean;
};

type Paged = { total?: number; next?: unknown } | null | undefined;

const usableTotal = (total: number | undefined): number | null =>
  typeof total === "number" && Number.isFinite(total) && total > 0 ? Math.trunc(total) : null;

/** What the tape's head should be told about a page: its rows, its collection size, and whether it is partial. */
export function tapeCount(page: Paged, loaded: number): TapeCount {
  return {
    count: Math.max(0, Math.trunc(loaded)),
    total: usableTotal(page?.total),
    // A page with somewhere to go next is not the whole collection, whatever the total says.
    more: page?.next !== null && page?.next !== undefined,
  };
}

/** The label under the tape: how many songs, out of how many, and whether it is still only part. */
export function tapeCountLabel(count: number, total?: number | null, more = false): string {
  const rows = Math.max(0, Math.trunc(Number.isFinite(count) ? count : 0));
  const songs = rows === 1 ? "song" : "songs";
  const known = usableTotal(total ?? undefined);
  if (known !== null && known > rows) return `${rows} of ${known} songs`;
  if (known === null && more) return `${rows} ${songs} so far`;
  return `${rows} ${songs}`;
}
