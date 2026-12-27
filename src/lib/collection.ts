/**
 * Paging for library and detail collections.
 *
 * Each page says where the next one starts. That position comes from what Spotify
 * sent, never from how many items are on screen: unusable rows are filtered out
 * and repeats merged, so the two counts drift apart and a list would end early.
 * Search has its own rules in search-paging.ts.
 */
export type CollectionPage<T, C extends number | string = number> = {
  items: T[];
  /** Absent when Spotify does not supply one. */
  total?: number;
  /** Where the next request starts, or null at the end. */
  next: C | null;
};


export type CollectionState<T, C extends number | string = number> = CollectionPage<T, C>;

export const emptyCollection = <T, C extends number | string = number>(): CollectionState<T, C> => ({
  items: [],
  next: null,
});

type Paged = { items: unknown[]; total?: unknown; next?: unknown; cursors?: { after?: unknown } };

/** A body with no item list is a failed read, not an empty collection. */
export function readPaged(body: unknown): Paged {
  if (!body || typeof body !== "object" || !Array.isArray((body as Paged).items)) {
    throw new Error("Spotify sent a list Cassette could not read.");
  }
  return body as Paged;
}


const totalOf = (paged: Paged) => (typeof paged.total === "number" ? paged.total : undefined);

/** For endpoints paged by `offset`. `items` is the mapped form of the rows. */
export function offsetPage<T>(body: unknown, items: T[], offset: number, limit: number): CollectionPage<T> {
  const paged = readPaged(body);
  const rows = paged.items.length;
  const next = offset + rows;
  const total = totalOf(paged);
  const more =
    paged.next !== undefined ? paged.next !== null : total !== undefined ? next < total : rows >= limit;
  // An empty page cannot move the offset, whatever `next` claims.
  return { items, total, next: rows > 0 && more ? next : null };
}

/** For followed artists, which Spotify pages by an `after` cursor. */

export function cursorPage<T>(body: unknown, items: T[]): CollectionPage<T, string> {
  const paged = readPaged(body);
  const after = paged.cursors?.after;
  const next = paged.next !== null && typeof after === "string" && after ? after : null;
  return { items, total: totalOf(paged), next };
}

export function addPage<T extends { id: string }, C extends number | string>(
  state: CollectionState<T, C>,
  page: CollectionPage<T, C>,
  from: C | undefined,
  { keepRepeats = false } = {},
): CollectionState<T, C> {
  // Saved items can shift between requests and arrive twice. A playlist can hold
  // the same track twice on purpose, so it keeps every row.
  const seen = new Set(state.items.map((item) => item.id));

  const fresh = keepRepeats ? page.items : page.items.filter((item) => !seen.has(item.id));
  return {
    items: [...state.items, ...fresh],
    total: page.total ?? state.total,
    // A position that did not move would be requested forever.
    next: page.next === from ? null : page.next,
  };
}
