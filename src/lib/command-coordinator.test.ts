import { afterEach, describe, expect, it, vi } from "vitest";
import {
  coordinateEngine,
  createCoordinator,
  MAX_WAITING_SKIPS,
  specFor,
  TIMED_OUT,
  CANCELLED,
} from "./command-coordinator";
import { emptySnapshot, type PlaybackEngine, type PlaybackSnapshot } from "./playback";

afterEach(() => vi.useRealTimers());

/** Commands that stay in flight until the test lets them go. */
function harness(options: Parameters<typeof createCoordinator>[0] = {}) {
  const coordinator = createCoordinator(options);
  const ran: string[] = [];

  const release: ((error?: Error) => void)[] = [];
  const press = (name: Parameters<typeof specFor>[0], value?: unknown) =>
    coordinator.submit(specFor(name, value), () => {
      ran.push(value === undefined ? name : `${name}:${String(value)}`);
      return new Promise<void>((resolve, reject) => {
        release.push((error) => (error ? reject(error) : resolve()));
      });
    });
  const finishAll = async () => {
    for (let i = 0; i < 40; i += 1) {
      release.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { coordinator, ran, release, press, finishAll };
}


describe("command coordinator", () => {
  it("sends a double press once", async () => {
    const { press, ran, finishAll } = harness();
    const first = press("pause");
    expect(press("pause")).toBe(first);
    await finishAll();
    expect(ran).toEqual(["pause"]);
  });

  it("lets the latest of conflicting presses win", async () => {
    const { press, ran, finishAll } = harness();
    const all = [press("play"), press("pause"), press("play"), press("pause")];
    all.push(press("setVolume", 0.2), press("setVolume", 0.5), press("seek", 1), press("seek", 9));
    await finishAll();
    await Promise.all(all);

    expect(ran).toEqual(["play", "pause", "setVolume:0.5", "seek:9"]);
  });

  it("counts skips up to a ceiling", async () => {
    const { press, ran, finishAll } = harness();
    for (let i = 0; i < 20; i += 1) void press("next");
    await finishAll();
    expect(ran).toHaveLength(1 + MAX_WAITING_SKIPS);
  });

  it("does not send what was waiting behind a fatal failure", async () => {
    const lost = new Error("device gone");
    const { press, ran, release } = harness({ isFatal: (error) => error === lost });
    const first = press("next");
    const second = press("pause");
    await new Promise((resolve) => setTimeout(resolve, 0));

    release[0](lost);
    await expect(first).rejects.toBe(lost);
    await expect(second).rejects.toBe(lost);
    expect(ran).toEqual(["next"]);
  });

  it("cancels a pending pull when pause is pressed, then pauses what is playing", async () => {
    const { press, ran, finishAll } = harness();
    // Pulling a tape: the play request is in flight and slow.
    const pull = press("playContext", "spotify:album:2");
    // Let the pull start, so this is about a command that is really in flight.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ran).toEqual(["playContext:spotify:album:2"]);

    // Pause must act on what is playing now, not queue behind the pull and then
    // pause the album that was only asked for.
    const pause = press("pause");
    await expect(pull).rejects.toThrow(CANCELLED);
    await finishAll();
    await expect(pause).resolves.toBeUndefined();
    expect(ran).toEqual(["playContext:spotify:album:2", "pause"]);
  });

  it("moves on at the deadline even when the work ignores the abort", async () => {
    vi.useFakeTimers();
    const coordinator = createCoordinator({ timeoutMs: 100 });
    const stuck = coordinator.submit(specFor("play"), () => new Promise(() => undefined));
    const expected = expect(stuck).rejects.toThrow(TIMED_OUT);
    await vi.advanceTimersByTimeAsync(100);
    await expected;
    expect(coordinator.busy()).toBe(false);
    await expect(coordinator.submit(specFor("pause"), async () => undefined)).resolves.toBeUndefined();
  });


  it("reads the real state once, after the last command of a burst", async () => {
    vi.useFakeTimers();
    const reconcile = vi.fn(async () => undefined);
    const coordinator = createCoordinator({ settleMs: 500, reconcile });
    for (const name of ["next", "next", "pause"] as const) {
      await coordinator.submit(specFor(name), async () => undefined);
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(reconcile).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(reconcile).toHaveBeenCalledTimes(1);
  });
});

describe("an engine behind the coordinator", () => {

  it("shows pending while a command is in flight and fails it on stop", async () => {
    const snapshot: PlaybackSnapshot = { ...emptySnapshot, connection: "ready" };
    const inner = {
      subscribe: (listener: (value: PlaybackSnapshot) => void) => {
        listener(snapshot);
        return () => undefined;
      },
      pause: () => new Promise<void>(() => undefined),
      stop: async () => undefined,
    } as unknown as PlaybackEngine;
    const engine = coordinateEngine(inner);
    const seen: boolean[] = [];
    engine.subscribe((value) => seen.push(value.pending));

    const command = engine.pause();
    const failed = expect(command).rejects.toThrow(/disconnected/);

    await engine.stop();
    await failed;

    expect(seen).toEqual([false, true, false]);
  });
});
