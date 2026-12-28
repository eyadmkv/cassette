/**
 * The crate's geometry, kept out of the component so the arithmetic can be checked without a
 * window. Every number here comes from the crate spec: the sleeve follows the height the deck
 * leaves, a strip behind the front record is always 56px, and a divider tab costs one slot.
 */
import type { Crate, CrateItem } from "./crate";
import type { LetterIndex, LetterIndexState, ShelfLetter } from "./shelf-index";

/** The sleeve, in px, from the height the deck leaves for the crate. */
export const SLEEVE_MIN = 200;
export const SLEEVE_MAX = 560;
/** The visible width of every record standing behind the front one, and of a divider tab. */
export const STRIP = 56;
export const CRATE_WALL = 12;
/** The index strip mounted on the crate's right wall, which the records stop short of. */
export const RAIL_WIDTH = 42;
/** The air under the box, so the crate stands on the deck instead of filling it edge to edge. */
export const CRATE_FLOOR_AIR = 20;
export const CRATE_LIP = 24;
export const CRATE_CLEAR_TOP = 16;

export function sleeveFor(deckHeight: number): number {
  if (!Number.isFinite(deckHeight)) return SLEEVE_MIN;
  // The crate stands on the deck and fills it: a box a third of the window with floor under it
  // reads as a stray object, not as furniture. A little air is left under the box so it is
  // standing on something rather than wedged into the window.
  const filled = deckHeight - (CRATE_WALL + CRATE_CLEAR_TOP + CRATE_LIP) - CRATE_FLOOR_AIR;
  return Math.round(Math.min(SLEEVE_MAX, Math.max(SLEEVE_MIN, filled)));
}

/** The crate box's own height: the record, the top wall, the air above it and the front lip. */
export function crateHeight(sleeve: number): number {
  return sleeve + CRATE_WALL + CRATE_CLEAR_TOP + CRATE_LIP;
}

/** How many items the cavity shows: the front record at full width, then one slot per strip. */
export function slotsFor(cavity: number, sleeve: number): number {
  if (!Number.isFinite(cavity) || cavity <= sleeve) return 1;
  return 1 + Math.floor((cavity - sleeve) / STRIP);
}

/** Only the artists and the dividers stand in the crate; albums live behind an artist. */
export function crateRun(crate: Crate): CrateItem[] {
  return crate.items.filter((item) => item.kind !== "album");
}

export type RunEntry = {
  item: CrateItem;
  /** Offset from the cavity's left edge. */
  x: number;
  width: number;
  /** The record at the front, which is the only one showing art. */
  front: boolean;
};

/**
 * The items visible from a front index: the front record at its full width, then one 56px strip
 * each, until the cavity is full. The run never stretches to fill: a short library leaves floor.
 */
export function runFor(run: CrateItem[], front: number, slots: number, sleeve: number): RunEntry[] {
  const entries: RunEntry[] = [];
  const start = Math.max(0, Math.min(run.length - 1, Math.trunc(front)));
  const count = Math.max(1, Math.trunc(slots));
  let slot = 0;
  let opens: CrateItem | null = null;
  for (let index = start; index < run.length && slot < count; index += 1) {
    const item = run[index];
    // A divider is not a record and takes no slot of its own: it stands on the first record of
    // its letter, in that record's slot. Given a slot it opened a full-height column of bare
    // back wall between the previous record and the letter it opens, which read as a fault.
    if (item.kind === "letter") {
      opens = item;
      continue;
    }
    const x = slot === 0 ? 0 : sleeve + (slot - 1) * STRIP;
    // A record's box is a full sleeve so it covers the right part of the one before it.
    entries.push({ item, x, width: sleeve, front: slot === 0 });
    // The tab is painted after the record it stands on, so it is never covered by it.
    if (opens && slot > 0) entries.push({ item: opens, x, width: STRIP, front: false });
    opens = null;
    slot += 1;
  }
  return entries;
}

/**
 * Where a flip lands, clamped at both ends of the run. The front is always a record: a divider is
 * never pulled out of the crate and never stands in the front slot, where it would hide the only
 * sleeve showing art. Landing on one moves to the record it opens.
 */
export function clampFront(run: CrateItem[], index: number): number {
  if (!run.length) return 0;
  let at = Math.max(0, Math.min(run.length - 1, Number.isFinite(index) ? Math.trunc(index) : 0));
  while (at < run.length - 1 && run[at].kind !== "artist") at += 1;
  while (at > 0 && run[at].kind !== "artist") at -= 1;
  return at;
}

/** The letter the front record files under, which is what the rail's match state follows. */
export function frontLetter(run: CrateItem[], front: number): ShelfLetter | null {
  for (let index = clampFront(run, front); index >= 0; index -= 1) {
    const item = run[index];
    if (item?.kind === "letter") return item.letter;
  }
  return null;
}

export type RailState = "match" | "partial" | "unknown" | "empty";

/**
 * One rail entry's state. Match outranks partial, partial outranks unknown, and an entry is only
 * empty when its count is known to be zero: an entry that has not been counted is not empty.
 */
export function railState(
  letters: LetterIndex,
  status: LetterIndexState,
  letter: ShelfLetter,
  match: ShelfLetter | null,
): RailState {
  const count = letters[letter]?.count ?? 0;
  if (match === letter && count > 0) return "match";
  // A group with records in the loaded set is partial until the whole index is in.
  if (count > 0) return "partial";
  return status === "complete" ? "empty" : "unknown";
}

/**
 * The index the rail lands on, in the run rather than in the whole crate: the divider the letter
 * opens with. The crate's own index counts albums too, so it cannot be used here directly.
 */
export function railTarget(run: CrateItem[], letter: ShelfLetter): number | null {
  const index = run.findIndex((item) => item.kind === "letter" && item.letter === letter);
  return index < 0 ? null : index;
}
