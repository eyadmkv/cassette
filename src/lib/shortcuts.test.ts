import { describe, expect, it } from "vitest";
import {
  TRANSPORT_SHORTCUTS,
  shortcutFor,
  transportShortcutSentence,
  type ShortcutEvent,
  type TransportShortcut,
} from "./shortcuts";

/** An event with nothing held, which each test adds to. */
function key(over: Partial<ShortcutEvent> = {}): ShortcutEvent {
  return { code: "", key: "", ctrlKey: false, metaKey: false, altKey: false, ...over };
}

/**
 * The event a printed key describes, read back out of the words rather than out of the matcher:
 * that is what makes this a check on the two agreeing instead of the matcher checking itself.
 */
function eventFor(shortcut: TransportShortcut): ShortcutEvent {
  const parts = shortcut.printed.split(" + ").map((part) => part.trim());
  const held = parts.slice(0, -1);
  const last = parts[parts.length - 1];
  return key({
    code: last === "Space" ? "Space" : "",
    key: last === "Space" ? " " : last === "Left" ? "ArrowLeft" : last === "Right" ? "ArrowRight" : last,
    ctrlKey: held.includes("Ctrl"),
    metaKey: held.includes("Cmd"),
    altKey: held.includes("Alt"),
  });
}

describe("the transport shortcuts", () => {
  it("prints a key its own matcher accepts", () => {
    // A key changed in the matcher without the printed words following, or the other way round,
    // fails here rather than in Settings months later.
    for (const shortcut of TRANSPORT_SHORTCUTS) {
      expect(shortcut.matches(eventFor(shortcut)), shortcut.printed).toBe(true);
    }
  });

  it("does not fire when another key is held with it", () => {
    for (const shortcut of TRANSPORT_SHORTCUTS) {
      const withAlt = { ...eventFor(shortcut), altKey: true };
      expect(shortcut.matches(withAlt), `${shortcut.printed} with Alt`).toBe(false);
    }
  });

  it("gives every event at most one shortcut", () => {
    const events = TRANSPORT_SHORTCUTS.map(eventFor);
    const ids = events.map((event) => shortcutFor(event)?.id);
    expect(ids).toEqual(["toggle", "previous", "next"]);
  });

  it("leaves a key it does not own to whoever does", () => {
    expect(shortcutFor(key({ key: "a", code: "KeyA" }))).toBeNull();
    // Ctrl + Space is not play: nothing in the table claims a modified Space.
    expect(shortcutFor(key({ code: "Space", key: " ", ctrlKey: true }))).toBeNull();
    // A bare arrow belongs to the shelf, not to the transport.
    expect(shortcutFor(key({ key: "ArrowLeft" }))).toBeNull();
  });

  it("says what Settings prints, in the same words as the table", () => {
    const sentence = transportShortcutSentence();
    for (const shortcut of TRANSPORT_SHORTCUTS) {
      expect(sentence).toContain(`${shortcut.printed}: ${shortcut.does}`);
    }
    expect(sentence.endsWith(".")).toBe(true);
  });
});
