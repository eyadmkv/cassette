export type LabelIntensity = "low" | "medium" | "high";
export type ShelfOrder = "recently-played" | "artist-a-z" | "added";

export type ShelfSettings = {
  labelIntensity: LabelIntensity;
  shelfOrder: ShelfOrder;
  playOnPull: boolean;
  rememberPosition: boolean;
};

export const DEFAULT_SHELF_SETTINGS: ShelfSettings = {
  labelIntensity: "medium",
  shelfOrder: "recently-played",
  playOnPull: true,
  rememberPosition: true,
};

const STORAGE_KEY = "cassette.shelfSettings";

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readShelfSettings(storage = safeStorage()): ShelfSettings {
  if (!storage) return { ...DEFAULT_SHELF_SETTINGS };
  try {
    const value: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return { ...DEFAULT_SHELF_SETTINGS };
    const saved = value as Record<string, unknown>;
    return {
      labelIntensity:
        saved.labelIntensity === "low" || saved.labelIntensity === "high" || saved.labelIntensity === "medium"
          ? saved.labelIntensity
          : DEFAULT_SHELF_SETTINGS.labelIntensity,
      shelfOrder:
        saved.shelfOrder === "artist-a-z" || saved.shelfOrder === "recently-played" || saved.shelfOrder === "added"
          ? saved.shelfOrder
          : DEFAULT_SHELF_SETTINGS.shelfOrder,
      playOnPull: typeof saved.playOnPull === "boolean" ? saved.playOnPull : DEFAULT_SHELF_SETTINGS.playOnPull,
      rememberPosition:
        typeof saved.rememberPosition === "boolean"
          ? saved.rememberPosition
          : DEFAULT_SHELF_SETTINGS.rememberPosition,
    };
  } catch {
    return { ...DEFAULT_SHELF_SETTINGS };
  }
}

export function writeShelfSettings(settings: ShelfSettings, storage = safeStorage()): void {
  try {
    if (storage && !settings.rememberPosition) {
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter(
        (key): key is string => key !== null &&
          (key.startsWith("cassette-shelf-scroll:") || key.startsWith("cassette-shelf-focus:")),
      );
      keys.forEach((key) => storage.removeItem(key));
    }
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The controls still work for this run if browser storage is unavailable.
  }
}
