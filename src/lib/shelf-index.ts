export const SHELF_LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"] as const;
export const SHELF_QUERY_IDLE_MS = 1200;
export const SHELF_HOLD_DELAY_MS = 400;
export const SHELF_HOLD_REPEAT_MS = 120;

export type ShelfLetter = (typeof SHELF_LETTERS)[number];
export type LetterEntry = { count: number; firstIndex: number };
export type LetterIndex = Partial<Record<ShelfLetter, LetterEntry>>;
export type LetterIndexState = "loading" | "indexing" | "complete" | "partial";
export type LetterAvailability = "match" | "empty" | "unknown";

/** Normalize a title and typed prefix the same way for an A–Z shelf lookup. */
export function normalizeShelfLetters(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
}

export function firstShelfLetter(value: string): ShelfLetter | undefined {
  const first = normalizeShelfLetters(value)[0];
  if (!first) return undefined;
  return SHELF_LETTERS.includes(first as ShelfLetter) ? (first as ShelfLetter) : undefined;
}

/** Add one ordered page to the in-memory index without rescanning prior items. */
export function appendLetterIndex<T extends { name: string }>(
  index: LetterIndex,
  items: readonly T[],
  startIndex: number,
): LetterIndex {
  const next: LetterIndex = { ...index };
  items.forEach((item, offset) => {
    const letter = firstShelfLetter(item.name);
    if (!letter) return;
    const previous = next[letter];
    next[letter] = previous
      ? { count: previous.count + 1, firstIndex: previous.firstIndex }
      : { count: 1, firstIndex: startIndex + offset };
  });
  return next;
}

export function nextShelfLetter(
  index: LetterIndex,
  state: LetterIndexState,
  current: ShelfLetter,
  direction: -1 | 1,
): ShelfLetter {
  const currentIndex = SHELF_LETTERS.indexOf(current);
  for (let distance = 1; distance <= SHELF_LETTERS.length; distance += 1) {
    const nextIndex = (currentIndex + direction * distance + SHELF_LETTERS.length * 2) % SHELF_LETTERS.length;
    const candidate = SHELF_LETTERS[nextIndex];
    if (letterAvailability(index, state, candidate) !== "empty") return candidate;
  }
  return current;
}

/** The query is constrained to letters; a missing prefix never falls through. */
export function findShelfPrefix<T extends { name: string }>(
  items: readonly T[],
  query: string,
): number {
  const prefix = normalizeShelfLetters(query);
  if (!prefix) return -1;
  return items.findIndex((item) => normalizeShelfLetters(item.name).startsWith(prefix));
}

/** Treat another key after the idle window as the start of a fresh query. */
export function appendShelfQuery(current: string, key: string, lastAt: number, now: number): string {
  const previous = now - lastAt <= SHELF_QUERY_IDLE_MS ? current : "";
  return `${previous}${key.toUpperCase()}`;
}

export function letterAvailability(
  index: LetterIndex,
  state: LetterIndexState,
  letter: ShelfLetter,
): LetterAvailability {
  if ((index[letter]?.count ?? 0) > 0) return "match";
  return state === "complete" ? "empty" : "unknown";
}
