import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./native";

/**
 * What closing the window does, and whether the one-time notice has been answered.
 *
 * The Rust side owns this, because the decision is taken at the moment the window is closed and
 * there is no page round trip in between. The copy here is so Settings can draw the switch without
 * waiting for an answer, and every write goes to both.
 */
export type WindowBehaviour = {
  keepInTray: boolean;
  noticeSeen: boolean;
};

/** Closing quits until someone says otherwise: the app does not keep running unasked. */
export const DEFAULT_WINDOW_BEHAVIOUR: WindowBehaviour = { keepInTray: false, noticeSeen: false };

const STORAGE_KEY = "cassette.windowBehaviour";

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readWindowBehaviour(storage = safeStorage()): WindowBehaviour {
  if (!storage) return { ...DEFAULT_WINDOW_BEHAVIOUR };
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return { ...DEFAULT_WINDOW_BEHAVIOUR };
    const saved = value as Record<string, unknown>;
    return {
      keepInTray: saved.keepInTray === true,
      noticeSeen: saved.noticeSeen === true,
    };
  } catch {
    return { ...DEFAULT_WINDOW_BEHAVIOUR };
  }
}

/** Store the choice and put the tray in step with it, in the same call. */
export async function writeWindowBehaviour(
  next: WindowBehaviour,
  storage = safeStorage(),
): Promise<void> {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The switch still works for this run if storage is blocked.
  }
  if (!isTauri()) return;
  await invoke("window_behaviour_set", {
    keepInTray: next.keepInTray,
    noticeSeen: next.noticeSeen,
  });
}

/** Tell the native side whether anything is playing, so a close while silent stays quiet. */
export async function reportPlaying(playing: boolean): Promise<void> {
  if (!isTauri()) return;
  await invoke("playback_playing_set", { playing });
}
