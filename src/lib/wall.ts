/* Cassette widths and gaps vary by a few pixels, but the layout stays stable as pages load. */
export type Placed = { index: number; x: number; width: number; depth: number; tilt: number };

const PAD = 12;
/**
 * A case runs from 100 to 122 wide. The rack packs each tape at its own width, so nothing
 * depends on one column width closing exactly; a wall of identical spines with uneven gaps
 * reads as mechanical, which is why the width varies and the gaps are not made to absorb it.
 */
export const MIN_WIDTH = 100;
export const MAX_WIDTH = 122;
/** The widest a tape plus its widest gap can be, for sizing a single row of the rack. */
export const MAX_PITCH = MAX_WIDTH + 12;
const GAPS = [3, 4, 5, 6, 7, 9, 12];

/** A steady hash, so a tape keeps its width, gap and lean between renders and visits. */
function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  }
  return value >>> 0;
}

export function packRows(ids: string[], rowWidth: number, pad = PAD): Placed[][] {
  const rows: Placed[][] = [];
  if (!ids.length || rowWidth <= pad * 2) return rows;

  let row: Placed[] = [];
  let x = pad;

  ids.forEach((id, index) => {
    const seed = hash(id);
    const width = MIN_WIDTH + ((seed >>> 5) % (MAX_WIDTH - MIN_WIDTH + 1));
    const gap = GAPS[(seed >>> 9) % GAPS.length];
    if (row.length && x + width > rowWidth - pad) {
      rows.push(row);
      row = [];
      x = pad;
    }
    row.push({
      index,
      x,
      width,
      depth: ((seed >>> 16) % 5) - 2,
      tilt: ((seed >>> 21) % 7 - 3) * 0.12,
    });
    x += width + gap;
  });
  if (row.length) rows.push(row);
  return rows;
}

export type SavedShelfFocus = { id?: string; index: number };

/** Restore the exact item when present, or the closest loaded position while paging it in. */
export function restoreFocusIndex(ids: readonly string[], saved: SavedShelfFocus): number {
  if (saved.id) {
    const match = ids.indexOf(saved.id);
    if (match >= 0) return match;
  }
  const requested = Number.isSafeInteger(saved.index) && saved.index >= 0 ? saved.index : 0;
  return ids.length ? Math.min(requested, ids.length - 1) : 0;
}

/** Find the first and last placements intersecting a horizontal viewport in O(log n). */
export function visibleRange(placed: Placed[], left: number, right: number): { start: number; end: number } {
  let low = 0;
  let high = placed.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (placed[middle].x + placed[middle].width < left) low = middle + 1;
    else high = middle;
  }
  const start = low;
  high = placed.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (placed[middle].x <= right) low = middle + 1;
    else high = middle;
  }
  return { start, end: low };
}
