import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { MiniAction } from "./mini-bridge";
import type { PlaybackSnapshot } from "./playback";

/**
 * The taskbar thumbnail's transport row: previous, play or pause, next.
 *
 * Windows draws these itself, from icons registered against the window's handle, so they work
 * while the window is minimised and the page is not in the path at all. That puts the shape of
 * the row on this side and the drawing on the other: the window shell owns the handle and the
 * icons, and this file owns the two rules that decide what it is told.
 *
 * They are the same transport as the window and the tray, not a third one. A press comes back as
 * a `MiniAction`, which is the vocabulary the tray window already speaks, and the app answers it
 * with the same handlers it uses for the tray, so the three shells cannot drift apart.
 */

/** The three buttons, in the order Windows shows them. */
export type TaskbarButtonId = "previous" | "toggle" | "next";

/** What the window shell needs to know to draw the row, and nothing else. */
export type TaskbarRow = {
  /** Whether the row is drawn at all. */
  visible: boolean;
  /** Whether the middle button draws a pause glyph instead of a play one. */
  playing: boolean;
  /** The line the row shows on hover. */
  tooltip: string;
};

/** The command the window shell answers, and the event it sends presses back on. */
export const TASKBAR_COMMAND = "taskbar_set";
export const TASKBAR_ACTION_EVENT = "cassette://taskbar-action";

/** What the row says about a snapshot. */
export function taskbarRow(
  snapshot: Pick<PlaybackSnapshot, "connection" | "playing" | "track">,
): TaskbarRow {
  const track = snapshot.track;
  return {
    // No row until the engine is ready. A greyed button still asks to be clicked, and a click
    // that does nothing is worse than a button that was never there.
    visible: snapshot.connection === "ready",
    playing: Boolean(snapshot.playing),
    tooltip: track?.title ? `${track.title} — ${track.artist}` : "Cassette",
  };
}

/** Whether two rows would draw the same thing, so the clock ticking does not talk to the shell. */
export function sameTaskbarRow(a: TaskbarRow, b: TaskbarRow): boolean {
  return a.visible === b.visible && a.playing === b.playing && a.tooltip === b.tooltip;
}

/** What a press on a button asks the transport for, in the words the tray window already uses. */
export function taskbarAction(button: TaskbarButtonId): MiniAction {
  switch (button) {
    case "previous":
      return { kind: "previous" };
    case "next":
      return { kind: "next" };
    case "toggle":
      return { kind: "toggle" };
  }
}

/** Tell the window shell what to draw. A shell with no row yet simply draws none. */
export async function publishTaskbarRow(row: TaskbarRow): Promise<void> {
  try {
    await invoke(TASKBAR_COMMAND, { row });
  } catch {
    // Until the shell registers the row there is nothing to talk to, and that is not an error
    // the page should report: it would be an error on every launch on every platform.
  }
}

/** Answer presses from the row. Returns the unsubscribe, or nothing where there is no shell. */
export async function onTaskbarAction(
  handler: (action: MiniAction) => void,
): Promise<UnlistenFn | undefined> {
  try {
    return await listen<{ action?: TaskbarButtonId }>(TASKBAR_ACTION_EVENT, (event) => {
      const action = event.payload?.action;
      if (action === "previous" || action === "next" || action === "toggle") {
        handler(taskbarAction(action));
      }
    });
  } catch {
    return undefined;
  }
}
