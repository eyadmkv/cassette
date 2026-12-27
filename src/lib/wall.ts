/* Cassette widths and gaps vary by a few pixels, but the layout stays stable as pages load. */
export type Placed = { index: number; x: number; width: number; depth: number; tilt: number };

const PAD = 12;
const AVG_GAP = 6;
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

  const usable = rowWidth - pad * 2;
  const maxWidth = rowWidth < 620 ? 108 : 122;
  const maxColumns = Math.max(1, Math.floor((usable + AVG_GAP) / (maxWidth + AVG_GAP)));
  // Avoid leaving a short second shelf when the final few cases can fit with slightly slimmer labels.
  const columns = ids.length <= maxColumns + 3 ? ids.length : maxColumns;
  const base = Math.min(maxWidth, Math.floor((usable - (columns - 1) * AVG_GAP) / columns));
  let row: Placed[] = [];
  let x = pad;

  ids.forEach((id, index) => {
    const seed = hash(id);
    const width = Math.max(58, Math.min(maxWidth, base + [0, 1, 2, -1, 3, -2, 0, 2][seed % 8]));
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
