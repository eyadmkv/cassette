/**
 * Send at most one value per interval, and always the last one.
 *
 * A rotary control reports every pointer move. Sending each one spends a request per
 * step of the drag, which is one of the ways this app ran into Spotify's rate limit.
 * The first value goes at once so the knob feels direct; the values in between are
 * coalesced, and the value the drag ends on always goes.
 */
export type Sender<T> = {
  push: (value: T) => void;
  /** Send this value now, whatever the interval says. */
  flush: (value: T) => void;
  /** Drop anything waiting to be sent. */
  cancel: () => void;
};

export function throttle<T>(
  send: (value: T) => void,
  intervalMs: number,
  now: () => number = () => Date.now(),
): Sender<T> {
  let last = Number.NEGATIVE_INFINITY;
  let pending: T | undefined;
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const fire = () => {
    if (!waiting) return;
    const value = pending as T;
    waiting = false;
    pending = undefined;
    last = now();
    send(value);
  };

  const schedule = () => {
    if (timer !== null) return;
    const wait = Math.max(0, last + intervalMs - now());
    if (wait === 0) {
      fire();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      fire();
    }, wait);
  };

  return {
    push(value: T) {
      pending = value;
      waiting = true;
      schedule();
    },
    flush(value: T) {
      pending = value;
      waiting = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      fire();
    },
    cancel() {
      waiting = false;
      pending = undefined;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
