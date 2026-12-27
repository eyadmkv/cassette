import { closeToBackgroundSet } from "./native";

export type CloseToBackgroundSettings = { enabled: boolean };

export const DEFAULT_CLOSE_TO_BACKGROUND_SETTINGS: CloseToBackgroundSettings = {
  enabled: false,
};

const STORAGE_KEY = "cassette.closeToBackground";

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readCloseToBackgroundSettings(
  storage = safeStorage(),
): CloseToBackgroundSettings {
  if (!storage) return { ...DEFAULT_CLOSE_TO_BACKGROUND_SETTINGS };
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") {
      return { ...DEFAULT_CLOSE_TO_BACKGROUND_SETTINGS };
    }
    return { enabled: (value as Record<string, unknown>).enabled === true };
  } catch {
    return { ...DEFAULT_CLOSE_TO_BACKGROUND_SETTINGS };
  }
}

export function writeCloseToBackgroundSettings(
  settings: CloseToBackgroundSettings,
  storage = safeStorage(),
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // A full or unavailable store is not worth failing a preference over.
  }
}

export function syncCloseToBackgroundSetting(enabled: boolean): Promise<void> {
  return closeToBackgroundSet(enabled);
}
