/**
 * Which record the crate was showing, so coming back from a record lands where you left.
 *
 * The crate holds its front while it is on screen, and that is enough while the page is open.
 * Opening a record takes the crate off screen, and with it the state that remembered the front,
 * so Back used to land on the first record again however far you had flipped.
 *
 * The front is kept by identity, not by index: filing the crate differently moves every index,
 * and an index would then point at a different record. What is stored is the order it was filed
 * in and the key of the record at the front, and a front that does not survive the re-filing is
 * simply the first record again rather than the wrong one.
 */
import type { CrateOrder } from "./crate";

export type CrateFront = { order: CrateOrder; key: string };

const STORAGE_KEY = "cassette.crate.front";

const ORDERS: CrateOrder[] = ["artist", "records"];

export const isCrateOrder = (value: unknown): value is CrateOrder =>
  typeof value === "string" && (ORDERS as string[]).includes(value);

function safeStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** The remembered front, or null when there is none or it cannot be read. */
export function readCrateFront(storage?: Storage): CrateFront | null {
  const held = safeStorage(storage);
  if (!held) return null;
  try {
    const raw = held.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { order, key } = parsed as { order?: unknown; key?: unknown };
    if (!isCrateOrder(order) || typeof key !== "string" || !key) return null;
    return { order, key };
  } catch {
    // Anything unreadable is nothing remembered: a corrupt entry must not stop the crate opening.
    return null;
  }
}

export function writeCrateFront(front: CrateFront, storage?: Storage): void {
  const held = safeStorage(storage);
  if (!held) return;
  if (!isCrateOrder(front.order) || !front.key) return;
  try {
    held.setItem(STORAGE_KEY, JSON.stringify(front));
  } catch {
    // A full or blocked storage costs the memory, not the crate.
  }
}

export function clearCrateFront(storage?: Storage): void {
  const held = safeStorage(storage);
  if (!held) return;
  try {
    held.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do: the next read fails the same way and lands on the first record.
  }
}
