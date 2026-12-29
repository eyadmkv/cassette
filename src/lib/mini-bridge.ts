import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Repeat, Track } from "./playback";

/**
 * The one channel between the window that owns playback and the tray window that shows it.
 *
 * There are two webviews and one player: the engine lives in the main window, because that is
 * where the Spotify session is, and the tray window is a strip with buttons on it. So state goes
 * out as one message whenever the snapshot changes, and presses come back as one message each.
 * Nothing is polled and nothing is mirrored: the tray window draws what it was last told and
 * asks the main window to act.
 */

/** The tray window's label, as it is declared in tauri.conf.json. */
export const MINI_WINDOW = "tray";
/** The main window's label. */
export const MAIN_WINDOW = "main";

const STATE_EVENT = "cassette://mini-state";
const ACTION_EVENT = "cassette://mini-action";
const OPEN_EVENT = "cassette://mini-open";

export type MiniState = {
  track: Track | null;
  playing: boolean;
  /** Whether the play key offers Pause. Differs from `playing` under a pulled tape. */
  pausable: boolean;
  positionMs: number;
  /** Where `positionMs` was measured, so the tray window can run its own clock between reports. */
  anchor: { positionMs: number; atMs: number; speed: number } | null;
  durationMs: number;
  shuffle: boolean;
  repeat: Repeat;
  ready: boolean;
  /**
   * Every custom property the theme chain has put on the main window's root. The tray window is
   * a separate page and starts from the fallback palette, so without this it would be the one
   * unthemed surface on screen. Copied by name rather than by a list, so a token added to the
   * theme later crosses over without being added here too.
   */
  theme: Record<string, string>;
};

export type MiniAction =
  /**
   * The tray window opened and has nothing to draw.
   *
   * Events are fire and forget: a broadcast that happened before this window's listener existed
   * is gone, and a session that is playing steadily may not change again for minutes. Without
   * this, the popup opens on a born-empty snapshot and says "Nothing on the tape" while music is
   * playing in the window behind it. That was the bug.
   */
  | { kind: "sync" }
  | { kind: "toggle" }
  | { kind: "next" }
  | { kind: "previous" }
  | { kind: "seek"; positionMs: number }
  | { kind: "shuffle"; value: boolean }
  | { kind: "repeat"; value: Repeat };

/** Told to the tray window. Quiet when it is not open, which is the normal case. */
export async function broadcastMiniState(state: MiniState): Promise<void> {
  await emitTo(MINI_WINDOW, STATE_EVENT, state).catch(() => undefined);
}

export function onMiniState(handler: (state: MiniState) => void): Promise<UnlistenFn> {
  return listen<MiniState>(STATE_EVENT, (event) => handler(event.payload));
}

/** Sent by the tray window, answered in the window that owns the engine. */
export async function sendMiniAction(action: MiniAction): Promise<void> {
  await emitTo(MAIN_WINDOW, ACTION_EVENT, action).catch(() => undefined);
}

export function onMiniAction(handler: (action: MiniAction) => void): Promise<UnlistenFn> {
  return listen<MiniAction>(ACTION_EVENT, (event) => handler(event.payload));
}

/** The theme as it currently stands on this document's root. */
export function readThemeTokens(): Record<string, string> {
  if (typeof document === "undefined") return {};
  const computed = getComputedStyle(document.documentElement);
  const tokens: Record<string, string> = {};
  for (const name of Array.from(computed)) {
    if (name.startsWith("--")) {
      const value = computed.getPropertyValue(name).trim();
      if (value) tokens[name] = value;
    }
  }
  return tokens;
}

/** Wear a theme that was read in the other window. */
export function applyThemeTokens(tokens: Record<string, string>): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
}

/**
 * Told by the shell when the tray window has been shown.
 *
 * A window shown by the OS does not fire the page's own visibility or focus events, so this is the
 * only reliable moment for the popup to ask what is playing.
 */
export function onMiniOpen(handler: () => void): Promise<UnlistenFn> {
  return listen(OPEN_EVENT, () => handler());
}

/** Ask the window that owns playback to send its state again. */
export async function requestMiniState(): Promise<void> {
  await sendMiniAction({ kind: "sync" });
}
