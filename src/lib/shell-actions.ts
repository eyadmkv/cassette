/**
 * The press channel from the shells that are not the window: the tray popup and the taskbar
 * thumbnail row.
 *
 * One channel, opened once. The handler changes identity with the deck several times a second,
 * because the deck is derived from a snapshot that carries the playback position. Re-opening the
 * channel whenever the handler changed meant the subscription was torn down and rebuilt under a
 * stream of presses, and `listen` is asynchronous: a rebuild that began before the previous one
 * resolved left the old listener registered for good. Two listeners answer one press, the second
 * toggle submits a pause, and the pause cancels the command the first one had just started - which
 * the coordinator reports, correctly, as "A newer press replaced this one."
 *
 * So the channel is held open and the newest handler is called through this module. The guard is
 * untouched: one press arrives once, and the coordinator still orders what it is given.
 */
import type { MiniAction } from "./mini-bridge";

export type ShellHandler<P = MiniAction> = (payload: P) => void;
export type ShellOpener<P = MiniAction> = (
  handler: ShellHandler<P>,
) => Promise<(() => void) | undefined>;

export type HeldChannel = {
  /** The channel is open, or the open failed. Awaiting it is only for tests. */
  ready: Promise<void>;
  close: () => void;
};

/**
 * Open a channel once and keep it open.
 *
 * `latest` is read at delivery time rather than captured, so the handler can change without the
 * subscription changing. A channel that resolves after `close` unsubscribes itself instead of
 * leaving a listener behind, which is the same fault one layer down.
 */
export function holdChannel<P = MiniAction>(
  open: ShellOpener<P>,
  latest: () => ShellHandler<P>,
): HeldChannel {
  let closed = false;
  let stop: (() => void) | undefined;
  const ready = open((payload) => latest()(payload))
    .then((unlisten) => {
      if (closed) unlisten?.();
      else stop = unlisten;
    })
    .catch(() => undefined);
  return {
    ready,
    close: () => {
      closed = true;
      stop?.();
      stop = undefined;
    },
  };
}
