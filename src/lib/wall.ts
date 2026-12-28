/* Cassette widths vary with how long the tape plays, but the layout stays stable as pages load. */
export type Placed = { index: number; x: number; width: number; depth: number; tilt: number; y?: number; row?: number };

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
 * The track counts the widths are spread across: a single is the narrowest case and a
 * twenty-five track album or more is the widest. A count outside the range sits at an end.
 */
export const MIN_TRACKS = 1;
export const MAX_TRACKS = 25;

/**
 * A tape's width from how many tracks it holds, which the album payload already carries: a
 * thirty-track album stands wider than a five-track EP because it really is a bigger object.
 * Until a count is known the tape keeps a steady width of its own, so the row does not reflow
 * every time another page of albums lands.
 */
export function tapeWidth(id: string, trackCount?: number | null): number {
  const seed = hash(id);
  if (trackCount == null || !Number.isFinite(trackCount) || trackCount <= 0) return fallbackWidth(seed);
  const position = (trackCount - MIN_TRACKS) / (MAX_TRACKS - MIN_TRACKS);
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

/** A plank under each row, and the air between one plank and the next. */
export const PLANK_HEIGHT = 16;
export const ROW_GAP = 10;
/** The face's own margins: 7 at the sides, 5 at the foot, 7 above the insert. */
export const FACE_SIDE = 7;
export const FACE_TOP = 7;
export const FACE_BOTTOM = 5;

/**
 * Room the label band needs under the window: a title, an artist and a side at their smallest.
 * Below this the three lines start clipping rather than merely tightening.
 */
export const LABEL_BAND = 34;

/**
 * The art window is square, because a cover is square and a cropped cover is a lie about it: the
 * window is as wide as the face allows and as tall as it is wide, so the whole cover shows with no
 * crop and no bars. Everything below follows from that one decision.
 */
export function artWindow(width: number): number {
  return Math.max(1, width - FACE_SIDE * 2);
}

/**
 * The shortest a face can be with a square window and a label band under it. A wide tape's window
 * is wider, so a wide tape cannot stand as short as a narrow one: the object's proportions follow
 * its own cover rather than a single height imposed on every tape.
 */
export function faceFloor(width: number): number {
  return FACE_TOP + artWindow(width) + LABEL_BAND + FACE_BOTTOM;
}

export const TAPE_MIN_HEIGHT = 132;
export const TAPE_MAX_HEIGHT = 240;
/** The shortest a row can stand and still hold a legible tape, plank included. */
export const ROW_MIN_PITCH = TAPE_MIN_HEIGHT + PLANK_HEIGHT + ROW_GAP;

export type RackRow = { index: number; y: number; placed: Placed[] };
export type RackLayout = {
  rows: RackRow[];
  placements: Placed[];
  tapeHeight: number;
  pitch: number;
  contentHeight: number;
};

/**
 * How many rows the window can hold. The wall is full of planks rather than one row at the
 * bottom of an empty board, so the row count comes from the height the window gives it.
 */
export function rowsThatFit(viewHeight: number, most = 6): number {
  if (!Number.isFinite(viewHeight) || viewHeight <= 0) return 1;
  return Math.max(1, Math.min(most, Math.floor(viewHeight / ROW_MIN_PITCH)));
}

/**
 * Lay the rack out in wrapped rows. Tape height follows the row height, which follows the
 * window, so a tall window shows a few taller planks and a short one fewer; past that the
 * rows stack and the wall scrolls down. Nothing runs past the wall's width, so the rack no
 * longer scrolls sideways.
 */
export function rackLayout(
  ids: string[],
  rowWidth: number,
  viewHeight: number,
  widthFor?: (id: string, index: number) => number | null,
  pad = PAD,
  /** Width the letter dock keeps at the wall's right end, taken out of every row. */
  reserve = 0,
): RackLayout {
  const rowRoom = Math.max(pad * 2 + MAX_PITCH, rowWidth - reserve);
  const fit = rowsThatFit(viewHeight);
  const air = PLANK_HEIGHT + ROW_GAP;
  const room = viewHeight - pad * 2;
  const tapeFor = (rows: number) =>
    Math.round(Math.min(TAPE_MAX_HEIGHT, Math.max(TAPE_MIN_HEIGHT, (room - rows * air) / rows)));
  // A row fills to capacity and the cabinet is as tall as its rows need, so a short
  // collection is a short cabinet rather than sparse rows reaching for the window.
  // A row is as tall as its tallest tape needs to be: with a square window the widest case in the
  // row sets the floor, and the window's own height still decides when it can give more.
  const widest = ids.reduce((max, id, index) => {
    const width = widthFor ? (widthFor(id, index) ?? tapeWidth(id)) : tapeWidth(id);
    return Math.max(max, Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
  }, MIN_WIDTH);
  const tapeHeight = Math.max(tapeFor(fit), faceFloor(widest));
  const packed = packRows(ids, rowRoom, widthFor, pad);
  const pitch = tapeHeight + air;
  const rows: RackRow[] = packed.map((placed, index) => ({
    index,
    y: Math.round(pad + index * pitch),
    placed,
  }));
  const placements: Placed[] = [];
  for (const row of rows) {
    for (const spot of row.placed) placements[spot.index] = { ...spot, y: row.y, row: row.index };
  }
  return { rows, placements, tapeHeight, pitch, contentHeight: pad * 2 + rows.length * pitch };
}

/** The rows intersecting a vertical viewport, with one row of slack on either side. */
export function visibleRows(rows: RackRow[], pitch: number, top: number, bottom: number): RackRow[] {
  return rows.filter((row) => row.y + pitch > top - pitch && row.y < bottom + pitch);
}
