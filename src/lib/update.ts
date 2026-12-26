/**
 * Auto-update for the packaged app.
 *
 * The rules this file keeps:
 *  - Checking never installs anything. A download starts only when the listener asks.
 *  - Restarting is their choice. On Windows the install ends the process, so nothing
 *    here restarts the app on its own, ever.
 *  - A check that fails quietly stays quiet: a launch check should not put an error on
 *    a screen where nothing was asked for. Only a check they pressed says it failed.
 *  - The refresh token lives in the app config directory and not in the install
 *    directory, so an upgrade does not sign anyone out. Nothing in this file touches
 *    credentials.
 */

export type UpdatePhase =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "ready"
  | "error";

export type UpdateState = {
  phase: UpdatePhase;
  version?: string;
  notes?: string;
  /** 0 to 100 while downloading, when the server said how big the file is. */
  progress?: number;
  message?: string;
};

export type UpdateEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number; contentLength?: number } }
  | { event: "Finished" };

export type UpdateHandle = {
  version: string;
  notes?: string;
  downloadAndInstall: (onEvent: (event: UpdateEvent) => void) => Promise<void>;
};

export type UpdateBackend = {
  currentVersion: () => Promise<string>;
  check: () => Promise<UpdateHandle | null>;
  relaunch: () => Promise<void>;
};

export type UpdaterOptions = {
  /** How often a running app looks again. Six hours by default. */
  intervalMs?: number;
  onState?: (state: UpdateState) => void;
};

/** Compare two dotted versions, ignoring a leading v and any pre-release suffix. */
export function isNewer(candidate: string, current: string): boolean {
  const parse = (value: string) =>
    value
      .trim()
      .replace(/^v/i, "")
      .split("-")[0]
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const next = parse(candidate);
  const now = parse(current);
  for (let index = 0; index < Math.max(next.length, now.length, 3); index += 1) {
    const a = next[index] ?? 0;
    const b = now[index] ?? 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return false;
}

/** A percentage from a progress event, or undefined when the size is unknown. */
export function progressPercent(
  received: number,
  total: number | undefined,
): number | undefined {
  if (!total || total <= 0) return undefined;
  return Math.min(100, Math.max(0, Math.round((received / total) * 100)));
}

export function createUpdater(backend: UpdateBackend, options: UpdaterOptions = {}) {
  const intervalMs = options.intervalMs ?? 6 * 60 * 60 * 1000;
  let state: UpdateState = { phase: "idle" };
  let handle: UpdateHandle | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let busy = false;

  const set = (next: UpdateState) => {
    state = next;
    options.onState?.(state);
  };

  const check = async (opts: { quiet?: boolean } = {}): Promise<UpdateState> => {
    if (busy) return state;
    busy = true;
    const previous = state;
    set({ phase: "checking", version: previous.version });
    try {
      const found = await backend.check();
      handle = found;
      if (!found) {
        const version = await backend.currentVersion().catch(() => previous.version ?? "");
        set({ phase: "current", version });
        return state;
      }
      set({ phase: "available", version: found.version, notes: found.notes });
      return state;
    } catch (error) {
      // A quiet check leaves what was on screen alone; one they asked for explains.
      if (opts.quiet) {
        set(previous);
        return state;
      }
      set({
        phase: "error",
        version: previous.version,
        message:
          error instanceof Error
            ? `Cassette could not check for an update. ${error.message}`
            : "Cassette could not check for an update.",
      });
      return state;
    } finally {
      busy = false;
    }
  };

  const install = async (): Promise<UpdateState> => {
    if (!handle) return state;
    const version = handle.version;
    let received = 0;
    let total: number | undefined;
    set({ phase: "downloading", version, progress: 0 });
    try {
      await handle.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength;
          set({ phase: "downloading", version, progress: 0 });
        } else if (event.event === "Progress") {
          received += event.data.chunkLength;
          total = event.data.contentLength ?? total;
          set({ phase: "downloading", version, progress: progressPercent(received, total) });
        }
      });
      set({ phase: "ready", version });
      return state;
    } catch (error) {
      set({
        phase: "error",
        version,
        message:
          error instanceof Error
            ? `The update could not be installed. ${error.message}`
            : "The update could not be installed.",
      });
      return state;
    }
  };

  /** Only ever called from a control the listener pressed. */
  const restart = async (): Promise<void> => {
    if (state.phase !== "ready") return;
    await backend.relaunch();
  };

  const start = (): void => {
    void check({ quiet: true });
    if (timer !== null) return;
    timer = setInterval(() => {
      // An offered update is waiting for them, and an installing one is under way;
      // in both cases there is nothing left to look for.
      if (state.phase === "available" || state.phase === "ready" || state.phase === "downloading") {
        return;
      }
      void check({ quiet: true });
    }, intervalMs);
  };

  const stop = (): void => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  return {
    check,
    install,
    restart,
    start,
    stop,
    state: () => state,
  };
}

export type Updater = ReturnType<typeof createUpdater>;

/**
 * The packaged app's backend. The plugin modules are imported lazily so the browser
 * preview, where they do not exist, still builds and runs.
 */
export const tauriBackend: UpdateBackend = {
  async currentVersion() {
    const { getVersion } = await import("@tauri-apps/api/app");
    return getVersion();
  },
  async check() {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return null;
    return {
      version: update.version,
      notes: update.body,
      downloadAndInstall: (onEvent) => update.downloadAndInstall(onEvent),
    };
  },
  async relaunch() {
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
};
