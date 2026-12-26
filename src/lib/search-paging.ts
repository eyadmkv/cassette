/**
 * Paging state for search results.
 *
 * Spotify's search returns ten results per request and pages by offset. Offset
 * paging over an ordering that can shift between requests has two failure modes:
 * the same item can arrive twice, and an item can be skipped entirely. The second
 * one is Spotify's to fix; the first one is ours, and it is handled here.
 */
export type Page<T> = { items: T[]; total: number };

export type PageState<T> = {
  items: T[];
  total: number;
  /** No further pages will be requested. */
  done: boolean;
};

export const emptyPageState = <T>(): PageState<T> => ({ items: [], total: 0, done: false });

/**
 * Add a page to what is already loaded, keeping one copy of each item.
 *
 * The offset Spotify sees is derived from how many items we hold, so a repeat
 * that survived the merge would also push the next request one item too far and
 * cause a second, different gap. Deduplicating on merge keeps the two problems
 * from compounding.
 */
export function mergePage<T extends { id: string }>(state: PageState<T>, page: Page<T>): PageState<T> {
  const seen = new Set(state.items.map((item) => item.id));
  const fresh = page.items.filter((item) => !seen.has(item.id));
  return {
    items: [...state.items, ...fresh],
    total: page.total,
    // A page that brings nothing new cannot move the offset, so asking again
    // would request the same position forever.
    done:
      state.done ||
      page.items.length === 0 ||
      fresh.length === 0 ||
      state.items.length + fresh.length >= page.total,
  };
}

/**
 * True when a response belongs to a request the user has already moved away from.
 * The component takes the request id before it calls Spotify and drops the answer
 * if the id has moved on, which is what stops a slow page from being appended to
 * results for a query the user has left.
 */
export const isStale = (requestId: number, latestRequestId: number): boolean =>
  requestId !== latestRequestId;


/**
 * Synchronous guard for page requests. React state updates are asynchronous, so
 * a disabled/loading button alone cannot prevent two clicks in the same render
 * from requesting the same offset.
 */
export function createPageRequestGate() {
  const active = new Set<string>();
  return {
    acquire(key: string): boolean {
      if (active.has(key)) return false;
      active.add(key);
      return true;
    },
    release(key: string): void {
      active.delete(key);
    },
  };
}

export const pageRequestKey = (query: string, kind: string, offset: number): string =>
  JSON.stringify([query, kind, offset]);
