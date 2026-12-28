import { useEffect, useSyncExternalStore } from "react";
import { addPage, emptyCollection } from "./collection";
import { DEFAULT_RETRY_AFTER_S, SpotifyApiError } from "./spotify/api";
import type { Catalog } from "./spotify/catalog";
import type { Album } from "./spotify/types";
import { appendLetterIndex, type LetterIndex } from "./shelf-index";
import { pageFailure } from "./page-failure";

export const SAVED_ALBUM_SCAN_PAGE_DELAY_MS = 450;

type ScanStatus = "loading" | "indexing" | "complete" | "partial";

export type SavedAlbumIndexSnapshot = {
  items: Album[];
  total?: number;
  next: number | null;
  index: LetterIndex;
  status: ScanStatus;
  message?: string;
  /** The scan stopped because of the connection, which has its own screen state. */
  connection: boolean;
  scannedPages: number;
};

export type SavedAlbumIndexScan = {
  getSnapshot: () => SavedAlbumIndexSnapshot;
  subscribe: (listener: () => void) => () => void;
  start: () => void;
  resume: () => void;
};

const pause = (milliseconds: number) =>
  new Promise<void>((resolve) => globalThis.setTimeout(resolve, milliseconds));

export function createSavedAlbumIndexScan(
  catalog: Pick<Catalog, "savedAlbums">,
  pageDelayMs = SAVED_ALBUM_SCAN_PAGE_DELAY_MS,
): SavedAlbumIndexScan {
  let snapshot: SavedAlbumIndexSnapshot = {
    items: [],
    next: 0,
    index: {},
    status: "loading",
    scannedPages: 0,
    connection: false,
  };
  const listeners = new Set<() => void>();
  let running = false;
  let rateLimitRetries = 0;
  let collectionChanged = false;

  const publish = (next: SavedAlbumIndexSnapshot) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const run = async () => {
    if (running || snapshot.status === "complete" || snapshot.next === null) return;
    running = true;
    publish({ ...snapshot, status: snapshot.items.length ? "indexing" : "loading", message: undefined });
    try {
      while (running && snapshot.next !== null) {
        if (snapshot.scannedPages > 0) await pause(pageDelayMs);
        if (!running || snapshot.next === null) return;

        const offset = snapshot.next;
        let page;
        try {
          page = await catalog.savedAlbums(offset);
        } catch (error) {
          if (error instanceof SpotifyApiError && error.kind === "rate-limit" && rateLimitRetries < 1) {
            rateLimitRetries += 1;
            const retryAfter = Math.max(error.retryAfterMs ?? DEFAULT_RETRY_AFTER_S * 1000, 1000);
            publish({
              ...snapshot,
              status: "indexing",
              message: "Spotify asked Cassette to pause. Indexing will resume after the cooldown.",
            });
            await pause(retryAfter + 500);
            continue;
          }
          publish({
            ...snapshot,
            status: "partial",
            connection: pageFailure(error).connection,
            message:
              error instanceof SpotifyApiError && error.kind === "rate-limit"
                ? "Spotify is still rate-limiting this scan. The index is partial; resume it later."
                : "Could not finish indexing saved albums. The index is partial; resume it later.",
          });
          return;
        }

        const current = { ...emptyCollection<Album>(), items: snapshot.items, total: snapshot.total, next: offset };
        const collection = addPage(current, page, offset);
        const added = collection.items.slice(snapshot.items.length);
        const total = snapshot.total ?? page.total ?? collection.total;
        if (snapshot.total !== undefined && page.total !== undefined && snapshot.total !== page.total) {
          collectionChanged = true;
        }
        if (added.length < page.items.length) collectionChanged = true;

        const cannotAdvance = page.next === offset;
        const reachedEnd = page.next === null;
        const countShort = reachedEnd && total !== undefined && collection.items.length < total;
        const next = cannotAdvance || countShort || (reachedEnd && collectionChanged) ? offset : page.next;
        const status = cannotAdvance || countShort || (reachedEnd && collectionChanged)
          ? "partial"
          : reachedEnd
            ? "complete"
            : "indexing";
        const message = cannotAdvance
          ? "Spotify did not advance to the next page. The index is partial; resume it later."
          : countShort
            ? "Some saved albums could not be indexed. The index is partial."
            : reachedEnd && collectionChanged
              ? "The saved-album collection changed during indexing. The index is partial."
              : undefined;

        publish({
          connection: false,
          items: collection.items,
          total,
          next,
          index: appendLetterIndex(snapshot.index, added, snapshot.items.length),
          status,
          message,
          scannedPages: snapshot.scannedPages + 1,
        });
        if (status === "partial" || status === "complete") return;
      }
    } finally {
      running = false;
    }
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => {
      void run();
    },
    resume: () => {
      if (snapshot.status !== "partial") return;
      if (snapshot.next === null) {
        snapshot = { ...snapshot, status: "partial", message: "This scan reached the end but was incomplete." };
        listeners.forEach((listener) => listener());
        return;
      }
      rateLimitRetries = 0;
      collectionChanged = false;
      void run();
    },
  };
}

const scans = new WeakMap<Catalog, SavedAlbumIndexScan>();

/** Keep one in-memory scan per Catalog for the lifetime of the current app session. */
export function savedAlbumIndexScan(catalog: Catalog): SavedAlbumIndexScan {
  let scan = scans.get(catalog);
  if (!scan) {
    scan = createSavedAlbumIndexScan(catalog);
    scans.set(catalog, scan);
  }
  return scan;
}

export function useSavedAlbumIndex(catalog: Catalog): SavedAlbumIndexSnapshot & { resume: () => void } {
  const scan = savedAlbumIndexScan(catalog);
  const snapshot = useExternalSnapshot(scan);
  useStartScan(scan);
  return { ...snapshot, resume: scan.resume };
}

function useExternalSnapshot(scan: SavedAlbumIndexScan): SavedAlbumIndexSnapshot {
  return useSyncExternalStore(scan.subscribe, scan.getSnapshot);
}

function useStartScan(scan: SavedAlbumIndexScan): void {
  useEffect(() => scan.start(), [scan]);
}
