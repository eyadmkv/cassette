/**
 * The one place playback commands are ordered. Both engines use it.
 *
 * - One command runs at a time, so only one device transfer can be in flight.
 * - A newer setting replaces an older one of the same kind that has not started:
 *   play/pause, seek, volume, shuffle, repeat, what to play, Play here.
 * - Pressing the same thing again joins the command already last in line.
 * - Skips and queue additions each count, with a ceiling on waiting skips.
 * - Every command has a deadline. A timeout or a lost device also fails what was
 *   waiting behind it, because those presses assumed a state that no longer holds.
 * - When the line empties, the engine is asked for the real state.
 */
import type { PlaybackEngine } from "./playback";

export const COMMAND_TIMEOUT_MS = 15_000;
/** Soloist queues a list one track at a time, so starting one takes longer. */

const LIST_TIMEOUT_MS = 60_000;
export const MAX_WAITING_SKIPS = 5;
export const SETTLE_MS = 600;

export const TIMED_OUT =
  "Spotify did not confirm the playback command before it timed out. Check the connection and active device, then try again.";
export const INTERRUPTED = "Playback command was interrupted because the player disconnected.";
export const LOST = "Cassette's player lost its connection. Press again once it is back.";
export const CANCELLED = "A newer press replaced this one.";

export type CommandSpec = {
  /** Commands in one slot replace each other while waiting. */
  slot?: string;
  /** Two commands with one key ask for the same thing. */
  key?: string;
  skip?: boolean;
  timeoutMs?: number;
  /** A waiting or running command in this slot is cancelled by this one. */
  cancels?: string;
};

type CommandName = Exclude<keyof PlaybackEngine, "start" | "stop" | "getSnapshot" | "subscribe">;

export function specFor(name: CommandName, ...args: unknown[]): CommandSpec {
  const key = JSON.stringify([name, ...args]);
  switch (name) {
    case "play":
      return { slot: "transport", key };
    case "pause":
      // Pause means "stop what is playing", not "stop what I just asked for".
      // Without this the pause waited behind the pull and then paused the new
      // album while the old one kept playing.
      return { slot: "transport", key, cancels: "source" };
    case "next":
    case "previous":
      return { skip: true };
    case "playTracks":
      return { slot: "source", key, timeoutMs: LIST_TIMEOUT_MS };
    case "playContext":

      return { slot: "source", key };
    case "playHere":
      return { slot: "here", key };
    case "seek":
      return { slot: "seek", key };
    case "setVolume":
      return { slot: "volume", key };
    case "setShuffle":
      return { slot: "shuffle", key };
    case "setRepeat":
      return { slot: "repeat", key };
    case "enqueue":
      return {};
  }
}


type Entry = CommandSpec & {
  cancelled?: boolean;
  run: (signal: AbortSignal) => Promise<unknown>;
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
};

export type CoordinatorOptions = {
  timeoutMs?: number;
  settleMs?: number;
  onBusy?: (busy: boolean) => void;
  /** True when a failure means the commands waiting behind it must not run. */
  isFatal?: (error: unknown) => boolean;
  onTimeout?: () => void;
  /**
   * Read the real state. `current()` turns false once a newer command arrives.

   * `failed` says a command since the last read did not succeed.
   */
  reconcile?: (current: () => boolean, failed: boolean) => Promise<void>;
};

export function createCoordinator(options: CoordinatorOptions = {}) {
  let waiting: Entry[] = [];
  let active: { entry: Entry; controller: AbortController } | null = null;
  let revision = 0;
  let busy = false;
  let failed = false;
  let settle: ReturnType<typeof setTimeout> | null = null;

  const setBusy = (next: boolean) => {
    if (busy === next) return;
    busy = next;

    options.onBusy?.(next);
  };

  const cancelSettle = () => {
    if (settle !== null) clearTimeout(settle);
    settle = null;
  };

  const scheduleReconcile = () => {
    cancelSettle();
    const at = revision;
    settle = setTimeout(() => {
      settle = null;
      const hadFailure = failed;
      failed = false;
      void options.reconcile?.(() => at === revision && !busy, hadFailure).catch(() => undefined);

    }, options.settleMs ?? SETTLE_MS);
  };

  const execute = async (entry: Entry) => {
    const controller = new AbortController();
    const current = { entry, controller };
    active = current;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, entry.timeoutMs ?? options.timeoutMs ?? COMMAND_TIMEOUT_MS);
    // Some work cannot be aborted (the SDK, the token store, native calls). The
    // line must move on at the deadline whether or not that work returns.
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new Error(INTERRUPTED)), { once: true });

    });

    let failure: { error: unknown } | null = null;
    try {
      await Promise.race([aborted, Promise.resolve().then(() => entry.run(controller.signal))]);
    } catch (error) {
      failure = {
        error: entry.cancelled
          ? new Error(CANCELLED)
          : timedOut
            ? new Error(TIMED_OUT)
            : controller.signal.aborted
              ? new Error(INTERRUPTED)
              : error,
      };
    } finally {
      clearTimeout(timer);
    }


    // A reset has already dealt with the line; only settle this caller.
    if (active !== current) {
      if (failure) entry.reject(failure.error);
      else entry.resolve();
      return;
    }
    active = null;
    let dropped: Entry[] = [];
    if (failure && !entry.cancelled) {
      failed = true;
      if (timedOut) options.onTimeout?.();
      if (timedOut || options.isFatal?.(failure.error)) {
        dropped = waiting;
        waiting = [];
      }

    }
    pump();
    if (!failure) return entry.resolve();
    entry.reject(failure.error);
    // The same error, so the message on screen stays the cause.
    for (const other of dropped) other.reject(failure.error);
  };

  /**
   * Cancel everything in a slot, running or waiting, so the newer press acts on
   * what is actually happening instead of on what was asked for a moment ago.
   */
  const cancelSlot = (slot: string) => {
    const kept: Entry[] = [];
    for (const entry of waiting) {
      if (entry.slot === slot) {
        entry.cancelled = true;
        entry.reject(new Error(CANCELLED));
      } else {
        kept.push(entry);
      }
    }
    waiting = kept;
    if (active?.entry.slot === slot) {
      active.entry.cancelled = true;
      active.controller.abort();
    }
  };

  const pump = () => {
    if (active) return;
    const next = waiting.shift();
    if (next) {
      void execute(next);
      return;
    }
    setBusy(false);

    scheduleReconcile();
  };

  return {
    submit(spec: CommandSpec, run: Entry["run"]): Promise<void> {
      if (spec.cancels) cancelSlot(spec.cancels);
      if (spec.slot) {
        const replaced = waiting.filter((entry) => entry.slot === spec.slot && entry.key !== spec.key);
        waiting = waiting.filter((entry) => !replaced.includes(entry));
        // A replaced press is not a failure; the newer one speaks for it.
        for (const entry of replaced) entry.resolve();
      }
      const last = waiting[waiting.length - 1] ?? active?.entry;
      if (spec.key && last?.key === spec.key) return last.promise;
      if (spec.skip && waiting.filter((entry) => entry.skip).length >= MAX_WAITING_SKIPS) {
        return Promise.resolve();
      }


      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<void>((done, fail) => {
        resolve = done;
        reject = fail;
      });
      revision += 1;
      cancelSettle();
      waiting.push({ ...spec, run, promise, resolve, reject });
      setBusy(true);
      pump();
      return promise;
    },

    /** Whether a command of this kind is running or waiting. */

    has: (slot: string) => active?.entry.slot === slot || waiting.some((entry) => entry.slot === slot),
    busy: () => busy,
    revision: () => revision,

    /** The device or the session is gone: nothing waiting may run. */
    drop(error: Error) {
      const dropped = waiting;
      waiting = [];
      for (const entry of dropped) entry.reject(error);
    },

    /** Teardown: fail everything, including the command in flight. */
    reset() {
      revision += 1;
      cancelSettle();
      this.drop(new Error(INTERRUPTED));

      const running = active;
      active = null;
      running?.controller.abort();
      setBusy(false);
    },
  };
}

/** Put an engine that has no ordering of its own behind the coordinator. */
export function coordinateEngine(
  engine: PlaybackEngine,
  options: Omit<CoordinatorOptions, "onBusy" | "isFatal"> = {},
): PlaybackEngine {
  const busyListeners = new Set<() => void>();
  const coordinator = createCoordinator({
    ...options,

    onBusy: () => busyListeners.forEach((listener) => listener()),
    // Such an engine only fails when its connection does.
    isFatal: () => true,
  });
  const send = (name: CommandName, args: unknown[], run: () => Promise<void>) =>
    coordinator.submit(specFor(name, ...args), run);

  // The session can dispose an engine without going through this wrapper, and a
  // connection can drop by itself. Either way, waiting presses must not be sent.
  engine.subscribe((snapshot) => {
    if (snapshot.connection === "signed-out") coordinator.reset();
    else if (snapshot.connection !== "ready") coordinator.drop(new Error(LOST));
  });

  return {
    start: () => engine.start(),

    stop: async () => {
      coordinator.reset();
      await engine.stop();
    },
    getSnapshot: async () => {
      const snapshot = await engine.getSnapshot();
      return { ...snapshot, pending: snapshot.pending || coordinator.busy() };
    },
    subscribe(listener) {
      let latest: Parameters<typeof listener>[0] | null = null;
      const publish = () => {
        if (latest) listener({ ...latest, pending: latest.pending || coordinator.busy() });
      };
      busyListeners.add(publish);
      const stop = engine.subscribe((snapshot) => {
        latest = snapshot;

        publish();
      });
      return () => {
        busyListeners.delete(publish);
        stop();
      };
    },
    play: () => send("play", [], () => engine.play()),
    playHere: () => send("playHere", [], () => engine.playHere()),
    pause: () => send("pause", [], () => engine.pause()),
    next: () => send("next", [], () => engine.next()),
    previous: () => send("previous", [], () => engine.previous()),
    seek: (positionMs) => send("seek", [positionMs], () => engine.seek(positionMs)),
    setVolume: (volume) => send("setVolume", [volume], () => engine.setVolume(volume)),
    playTracks: (uris, startUri) =>
      send("playTracks", [uris, startUri], () => engine.playTracks(uris, startUri)),

    playContext: (uri) => send("playContext", [uri], () => engine.playContext(uri)),
    enqueue: (uri) => send("enqueue", [uri], () => engine.enqueue(uri)),
    setShuffle: (on) => send("setShuffle", [on], () => engine.setShuffle(on)),
    setRepeat: (mode) => send("setRepeat", [mode], () => engine.setRepeat(mode)),
  };
}
