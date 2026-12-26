/**
 * Sorting for search results.
 *
 * Spotify's search endpoint has no sort parameter, so ordering is done here from
 * the metadata each result actually carries. Two rules matter and are covered by
 * tests: the input array is never mutated, and a result that is missing the field
 * being sorted on goes to the end instead of jumping to the top as a zero.
 */

export type SortKind = "tracks" | "artists" | "albums" | "playlists";

export type SortKey = "relevance" | "name-asc" | "name-desc" | "popularity" | "newest" | "oldest";

export type Sortable = {
  name: string;
  popularity?: number;
  releaseDate?: string;
};

const LABELS: Record<SortKey, string> = {
  relevance: "Relevance",
  "name-asc": "Name A to Z",
  "name-desc": "Name Z to A",
  popularity: "Popularity",
  newest: "Newest first",
  oldest: "Oldest first",
};

/** Only the options that mean something for this content type. */
export function sortOptionsFor(kind: SortKind): SortKey[] {
  switch (kind) {
    case "tracks":
    case "artists":
      return ["relevance", "name-asc", "name-desc", "popularity"];
    case "albums":
      return ["relevance", "name-asc", "name-desc", "newest", "oldest"];
    case "playlists":
      return ["relevance", "name-asc", "name-desc"];
  }
}

export const sortLabel = (key: SortKey): string => LABELS[key];

export const defaultSort = (kind: SortKind): SortKey =>
  sortOptionsFor(kind).includes("relevance") ? "relevance" : "name-asc";

/** Keep a requested sort only if the current content type offers it. */
export const coerceSort = (kind: SortKind, key: SortKey): SortKey =>
  sortOptionsFor(kind).includes(key) ? key : defaultSort(kind);

const byName = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/**
 * Release dates come as year, year-month or full date depending on what Spotify
 * knows, so compare numeric parts and treat missing parts as zero.
 */
export function releaseRank(date?: string): number[] | null {
  if (!date) return null;
  const parts = date.split("-").map((part) => Number.parseInt(part, 10));
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return null;
  const [year = 0, month = 0, day = 0] = parts;
  if (year <= 0) return null;
  return [year, month, day];
}

/**
 * Order by release date. A result with no date always goes last, whichever
 * direction is asked for, so swapping the arguments for "newest" cannot drag an
 * unknown album to the top.
 */
const compareRelease = (
  a: string | undefined,
  b: string | undefined,
  direction: 1 | -1,
): number => {
  const left = releaseRank(a);
  const right = releaseRank(b);
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return direction * (left[i] - right[i]);
  }
  return 0;
};

export function sortResults<T extends Sortable>(items: readonly T[], key: SortKey): T[] {
  const copy = [...items];
  switch (key) {
    case "relevance":
      return copy;
    case "name-asc":
      return copy.sort((a, b) => byName(a.name, b.name));
    case "name-desc":
      return copy.sort((a, b) => byName(b.name, a.name));
    case "popularity":
      return copy.sort((a, b) => {
        const left = typeof a.popularity === "number" ? a.popularity : -1;
        const right = typeof b.popularity === "number" ? b.popularity : -1;
        return right - left;
      });
    case "newest":
      return copy.sort((a, b) => compareRelease(a.releaseDate, b.releaseDate, -1));
    case "oldest":
      return copy.sort((a, b) => compareRelease(a.releaseDate, b.releaseDate, 1));
  }
}
