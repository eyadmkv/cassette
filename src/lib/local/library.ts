/**
 * The local library as a screen sees it: the albums it holds, and the file URLs their covers need.
 *
 * The scan owns grouping, so this only asks for pages of albums and keeps them. A browser build
 * has no window to ask, and the commands answer empty there, so the shelf simply has no local
 * tapes rather than an error.
 */
import { useCallback, useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { isTauri } from "../native";
import { readAlbums } from "./client";
import { localLibraryEnabled } from "./feature";
import type { AlbumSummary } from "./types";

/** A cover the scan cached is a file on disk, and the webview needs it as a URL to draw it. */
export function artworkUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  // Already a URL: a cached cover can be one, and the harness points at a bundled file with a
  // relative path. Only a path that is a path needs the asset protocol.
  if (/^(https?|data|blob|asset):/.test(path) || path.startsWith("./") || path.startsWith("/")) return path;
  if (!isTauri()) return undefined;
  try {
    return convertFileSrc(path);
  } catch {
    return undefined;
  }
}

/**
 * A file on disk as a URL the webview can load. A plain browser preview has no asset protocol,
 * so the path comes back as it went in and the element decides what to do with it.
 */
export function fileUrl(path: string): string {
  if (/^(https?|data|blob|asset):/.test(path)) return path;
  if (!isTauri()) return path;
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

export type LocalLibrary = {
  status: "loading" | "ready" | "error";
  albums: AlbumSummary[];
  message?: string;
};

/** Every album in the local library, page by page. The album is the unit, so a page never splits one. */
export async function readAllLocalAlbums(): Promise<AlbumSummary[]> {
  // Off means nothing is read: the folder is not asked about, so a stale index cannot put tapes on
  // a shelf that is not offering the feature.
  if (!localLibraryEnabled()) return [];
  const albums: AlbumSummary[] = [];
  let offset = 0;
  // A library of a few thousand albums is a handful of pages; this bound only stops a server that
  // keeps answering the same offset from looping forever.
  for (let page = 0; page < 500; page += 1) {
    const answer = await readAlbums(offset, 200);
    albums.push(...answer.albums);
    if (answer.next === null) break;
    offset = answer.next;
  }
  return albums;
}

/** The local library, loaded once per mount. A scan elsewhere in the app is what changes it. */
export function useLocalLibrary(): LocalLibrary & { reload: () => void } {
  const [state, setState] = useState<LocalLibrary>({ status: "loading", albums: [] });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  useEffect(() => {
    let live = true;
    if (!localLibraryEnabled()) {
      // Ready with nothing in it, not loading: a shelf that waits forever for a feature that is off
      // is a shelf that looks broken.
      setState({ status: "ready", albums: [] });
      return () => {
        live = false;
      };
    }
    setState({ status: "loading", albums: [] });
    void readAllLocalAlbums()
      .then((albums) => {
        if (live) setState({ status: "ready", albums });
      })
      .catch((error: unknown) => {
        if (!live) return;
        setState({
          status: "error",
          albums: [],
          message: error instanceof Error ? error.message : String(error),
        });
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  return { ...state, reload };
}
