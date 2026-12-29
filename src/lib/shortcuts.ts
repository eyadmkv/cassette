/**
 * The transport keys, in one place, so the page that describes them cannot describe something
 * else.
 *
 * Settings prints this table and App dispatches from it. That is the whole arrangement: there is
 * no second list of keys in a paragraph for a person to keep in step, and a key that changes here
 * changes in both places or the test fails.
 *
 * The shelf has its own keys - arrows, Home and End, Page Up and Page Down, Enter, Escape - and
 * they stay in Shelf.tsx with the shelf, because they move a selection that only the shelf knows
 * about. Settings still describes them in prose, which is the honest place for them until the
 * shelf exposes its own table.
 */

/** The parts of a keyboard event this decides on. */
export type ShortcutEvent = {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
};

export type TransportShortcut = {
  /** What the handler does when this matches. */
  id: "toggle" | "previous" | "next";
  /** The key as a person reads it, which is also what Settings prints. */
  printed: string;
  /** What pressing it does, in the same words Settings prints. */
  does: string;
  /** True when this event is that key and nothing else is held with it. */
  matches(event: ShortcutEvent): boolean;
};

/** Nothing but the key itself: a modified Space is somebody else's shortcut. */
const alone = (event: ShortcutEvent): boolean => !event.ctrlKey && !event.metaKey && !event.altKey;

export const TRANSPORT_SHORTCUTS: readonly TransportShortcut[] = [
  {
    id: "toggle",
    printed: "Space",
    does: "play or pause",
    matches: (event) => event.code === "Space" && alone(event),
  },
  {
    id: "previous",
    printed: "Ctrl + Left",
    does: "previous track",
    matches: (event) => event.ctrlKey && !event.metaKey && !event.altKey && event.key === "ArrowLeft",
  },
  {
    id: "next",
    printed: "Ctrl + Right",
    does: "next track",
    matches: (event) => event.ctrlKey && !event.metaKey && !event.altKey && event.key === "ArrowRight",
  },
];

/** The shortcut this event is for, or null when the key belongs to something else. */
export function shortcutFor(event: ShortcutEvent): TransportShortcut | null {
  return TRANSPORT_SHORTCUTS.find((shortcut) => shortcut.matches(event)) ?? null;
}

/** The keys in one sentence, built from the table rather than written beside it. */
export function transportShortcutSentence(
  shortcuts: readonly TransportShortcut[] = TRANSPORT_SHORTCUTS,
): string {
  return `${shortcuts.map((shortcut) => `${shortcut.printed}: ${shortcut.does}`).join(". ")}.`;
}
