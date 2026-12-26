import { findCoverArtSpine } from "./native";

export type SpineAlbum = { id: string; name: string; by: string };
export type SpineResolution =
  | { kind: "found"; url: string }
  | { kind: "miss" }
  | { kind: "error" };

type StoredResolution = {
  version: 1;
  kind: SpineResolution["kind"];
  url?: string;
  checkedAt: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type SpineResolverOptions = {
  lookup?: (album: SpineAlbum) => Promise<string | null>;
  storage?: StorageLike | null;
  now?: () => number;
  wait?: (milliseconds: number) => Promise<void>;
  minimumIntervalMs?: number;
  errorCacheMs?: number;
};

const STORAGE_PREFIX = "cassette.spine.v1:";
const MINIMUM_INTERVAL_MS = 1_100;
const ERROR_CACHE_MS = 5 * 60_000;

const browserStorage = (): StorageLike | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

const defaultWait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, milliseconds));

const cacheKey = (album: SpineAlbum): string => `${STORAGE_PREFIX}${encodeURIComponent(album.id)}`;

const resultOf = (stored: StoredResolution): SpineResolution => {
  if (stored.kind === "found" && stored.url) return { kind: "found", url: stored.url };
  return stored.kind === "error" ? { kind: "error" } : { kind: "miss" };
};

const isStoredResolution = (value: unknown): value is StoredResolution => {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<StoredResolution>;
  return (
    item.version === 1 &&
    (item.kind === "found" || item.kind === "miss" || item.kind === "error") &&
    typeof item.checkedAt === "number" &&
    (item.kind !== "found" || typeof item.url === "string")
  );
};

/**
 * Caches positive and negative results per album. Calls are serialized and spaced
 * so one caller cannot accidentally exceed MusicBrainz's per-client request rate.
 */
export function createSpineResolver(options: SpineResolverOptions = {}) {
  const lookup = options.lookup ?? ((album: SpineAlbum) => findCoverArtSpine(album.name, album.by));
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? defaultWait;
  const minimumIntervalMs = options.minimumIntervalMs ?? MINIMUM_INTERVAL_MS;
  const errorCacheMs = options.errorCacheMs ?? ERROR_CACHE_MS;
  const memory = new Map<string, StoredResolution>();
  const inflight = new Map<string, Promise<SpineResolution>>();
  let queue: Promise<void> = Promise.resolve();
  let nextAllowedAt = 0;

  const read = (key: string): StoredResolution | undefined => {
    const memoryEntry = memory.get(key);
    if (memoryEntry) {
      if (memoryEntry.kind !== "error" || now() - memoryEntry.checkedAt < errorCacheMs) {
        return memoryEntry;
      }
      memory.delete(key);
    }
    try {
      const raw = storage?.getItem(key);
      if (!raw) return undefined;
      const parsed: unknown = JSON.parse(raw);
      if (!isStoredResolution(parsed)) {
        storage?.removeItem(key);
        return undefined;
      }
      if (parsed.kind === "error" && now() - parsed.checkedAt >= errorCacheMs) {
        storage?.removeItem(key);
        return undefined;
      }
      memory.set(key, parsed);
      return parsed;
    } catch {
      return undefined;
    }
  };

  const write = (key: string, stored: StoredResolution) => {
    memory.set(key, stored);
    try {
      storage?.setItem(key, JSON.stringify(stored));
    } catch {
      // The in-memory entry still prevents repeated lookups if browser storage is full.
    }
  };

  const enqueue = <T,>(work: () => Promise<T>): Promise<T> => {
    const operation = queue.then(async () => {
      const startsAt = Math.max(now(), nextAllowedAt);
      const delay = startsAt - now();
      if (delay > 0) await wait(delay);
      nextAllowedAt = Math.max(now(), startsAt) + minimumIntervalMs;
      return work();
    });
    queue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  };

  const resolve = (album: SpineAlbum): Promise<SpineResolution> => {
    const key = cacheKey(album);
    const cached = read(key);
    if (cached) return Promise.resolve(resultOf(cached));
    const pending = inflight.get(key);
    if (pending) return pending;

    const operation = enqueue(async () => {
      let stored: StoredResolution;
      try {
        const url = await lookup(album);
        stored = url
          ? { version: 1, kind: "found", url, checkedAt: now() }
          : { version: 1, kind: "miss", checkedAt: now() };
      } catch {
        stored = { version: 1, kind: "error", checkedAt: now() };
      }
      write(key, stored);
      return resultOf(stored);
    }).catch(() => {
      const stored: StoredResolution = { version: 1, kind: "error", checkedAt: now() };
      write(key, stored);
      return resultOf(stored);
    });

    inflight.set(key, operation);
    void operation.then(() => {
      if (inflight.get(key) === operation) inflight.delete(key);
    });
    return operation;
  };

  return { resolve };
}

export const spineResolver = createSpineResolver();
