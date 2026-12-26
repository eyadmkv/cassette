import { afterEach, describe, expect, it, vi } from "vitest";
import { throttle } from "./throttle";

afterEach(() => {
  vi.useRealTimers();
});

describe("throttle", () => {
  it("sends the first value at once, then at most one per interval", () => {
    vi.useFakeTimers();
    let clock = 0;
    const sent: number[] = [];
    const sender = throttle<number>((value) => sent.push(value), 150, () => clock);

    sender.push(1);
    sender.push(2);
    sender.push(3);
    expect(sent).toEqual([1]);

    clock = 200;
    vi.advanceTimersByTime(150);
    expect(sent).toEqual([1, 3]);
  });

  it("always sends the value the drag ended on", () => {
    vi.useFakeTimers();
    const clock = 0;
    const sent: number[] = [];
    const sender = throttle<number>((value) => sent.push(value), 150, () => clock);

    sender.push(10);
    for (let value = 11; value <= 60; value += 1) sender.push(value);
    sender.flush(60);
    expect(sent).toEqual([10, 60]);
  });

  it("turns a long drag into a handful of sends", () => {
    vi.useFakeTimers();
    let clock = 0;
    const sent: number[] = [];
    const sender = throttle<number>((value) => sent.push(value), 150, () => clock);

    for (let value = 0; value < 100; value += 1) {
      clock += 5;
      sender.push(value);
      vi.advanceTimersByTime(5);
    }
    expect(sent.length).toBeLessThan(10);
    expect(sent[sent.length - 1]).toBeLessThanOrEqual(99);
  });

  it("sends nothing after a cancel", () => {
    vi.useFakeTimers();
    let clock = 0;
    const sent: number[] = [];
    const sender = throttle<number>((value) => sent.push(value), 150, () => clock);
    sender.push(1);
    sender.push(2);
    sender.cancel();
    clock = 500;
    vi.advanceTimersByTime(500);
    expect(sent).toEqual([1]);
  });
});
