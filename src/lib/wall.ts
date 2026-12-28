/* Cassette widths vary with how long the tape plays, but the layout stays stable as pages load. */
export type Placed = { index: number; x: number; width: number; depth: number; tilt: number };

const PAD = 12;
/**
 * A case runs from 100 to 122 wide, and every gap between cases is the same 12. The width
 * carries the variation, so no row has to close to the viewport to look even: the rack is
 * allowed to run past the window and the plank scrolls.
 */
export const MIN_WIDTH = 100;
export const MAX_WIDTH = 122;
export const GAP = 12;
/** The widest a tape plus its gap can be, for sizing a single row of the rack. */
export const MAX_PITCH = MAX_WIDTH + GAP;

/**
 * The runtime range the widths are spread across. A tape is wider the longer it plays;
 * runtimes outside the range sit at an end rather than shrinking or growing without limit.
 */
export const MIN_RUNTIME_MS = 20 * 60_000;
export const MAX_RUNTIME_MS = 80 * 60_000;

/**
 * A tape's width from how long it plays. Until something knows the runtime the tape keeps a
 * steady width of its own, so the row does not reflow every time another page of albums lands.
 */
export function tapeWidth(id: string, runtimeMs?: number | null): number {
  const seed = hash(id);
  if (runtimeMs == null || !Number.isFinite(runtimeMs) || runtimeMs <= 0) return fallbackWidth(seed);
  const position = (runtimeMs - MIN_RUNTIME_MS) / (MAX_RUNTIME_MS - MIN_RUNTIME_MS);
  const clamped = Math.min(1, Math.max(0, position));
  return Math.round(MIN_WIDTH + clamped * (MAX_WIDTH - MIN_WIDTH));
}

/** A steady width for a tape whose runtime is not known yet, so the row does not reflow as pages load. */
function fallbackWidth(seed: number): number {
  return MIN_WIDTH + ((seed >>> 5) % (MAX_WIDTH - MIN_WIDTH + 1));
}

/** A steady hash, so a tape keeps its width, gap and lean between renders and visits. */
function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  }
  return value >>> 0;
}

export function packRows(
  ids: string[],
  rowWidth: number,
  widthFor?: (id: string, index: number) => number | null,
  pad = PAD,
): Placed[][] {
  const rows: Placed[][] = [];
  if (!ids.length || rowWidth <= pad * 2) return rows;

  let row: Placed[] = [];
  let x = pad;

  ids.forEach((id, index) => {
    const seed = hash(id);
    const width = widthFor ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, widthFor(id, index) ?? tapeWidth(id))) : tapeWidth(id);
    const gap = GAP;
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
