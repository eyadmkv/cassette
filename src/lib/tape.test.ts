import { describe, expect, it } from "vitest";
import {
  extendWind,
  FULL_RADIUS,
  HUB_RADIUS,
  packRadius,
  reelAngles,
  TURNS_PER_SIDE,
  WIND_CAP_TURNS,
  WIND_MS,
  WIND_TURN,
  windCurve,
  windFrom,
  windLeft,
} from "./tape";

const TURN = Math.PI * 2;

describe("the pack on a hub", () => {
  it("runs from the bare hub to the full pack", () => {
    expect(packRadius(0)).toBe(HUB_RADIUS);
    expect(packRadius(1)).toBe(FULL_RADIUS);
  });

  it("grows without ever going backwards", () => {
    let previous = 0;
    for (let step = 0; step <= 100; step += 1) {
      const radius = packRadius(step / 100);
      expect(radius).toBeGreaterThanOrEqual(previous);
      previous = radius;
    }
  });

  it("holds at the ends rather than trusting a position outside the side", () => {
    expect(packRadius(-2)).toBe(HUB_RADIUS);
    expect(packRadius(4)).toBe(FULL_RADIUS);
    expect(packRadius(Number.NaN)).toBe(HUB_RADIUS);
  });
});

describe("the reels at a position", () => {
  it("stands still at the start of the side", () => {
    expect(reelAngles(0)).toEqual({ supply: 0, takeUp: 0 });
  });

  it("has turned a whole side's worth of turns at the end of it", () => {
    const { supply, takeUp } = reelAngles(1);
    expect(supply).toBeCloseTo(TURNS_PER_SIDE * TURN, 6);
    expect(takeUp).toBeCloseTo(TURNS_PER_SIDE * TURN, 6);
  });

  it("turns both hubs the same way, so playing forward winds forward", () => {
    let before = reelAngles(0);
    for (let step = 1; step <= 50; step += 1) {
      const now = reelAngles(step / 50);
      expect(now.supply).toBeGreaterThan(before.supply);
      expect(now.takeUp).toBeGreaterThan(before.takeUp);
      before = now;
    }
  });

  it("winds back when the position goes back, so a rewind is a rewind", () => {
    const ahead = reelAngles(0.7);
    const back = reelAngles(0.2);
    expect(back.supply).toBeLessThan(ahead.supply);
    expect(back.takeUp).toBeLessThan(ahead.takeUp);
  });

  it("turns the small hub faster than the full one, the way a real cassette does", () => {
    const start = (reelAngles(0.02).takeUp - reelAngles(0).takeUp) / 0.02;
    const end = (reelAngles(1).takeUp - reelAngles(0.98).takeUp) / 0.02;
    expect(start).toBeGreaterThan(end * 2);
  });

  it("keeps the supply reel and the take-up reel adding up to one side, whatever the position", () => {
    // The two hubs are the same side seen from either end: what the supply has given up by this
    // point is exactly what the take-up has left to wind, so the pair always totals one side.
    const total = TURNS_PER_SIDE * TURN;
    for (const progress of [0, 0.1, 0.35, 0.5, 0.8, 1]) {
      expect(reelAngles(progress).supply + reelAngles(1 - progress).takeUp).toBeCloseTo(total, 9);
    }
  });
});

describe("the wind a skip adds", () => {
  it("sits below the resting angle for a step forward and above it for a step back", () => {
    expect(windFrom(0, 1)).toBeLessThan(0);
    expect(windFrom(0, -1)).toBeGreaterThan(0);
  });

  it("starts one skip's worth of turn from rest", () => {
    expect(windFrom(0, 1)).toBeCloseTo(-WIND_TURN * TURN, 9);
  });

  it("caps a run of presses, so five of them are one wind and not five", () => {
    let offset = 0;
    for (let press = 0; press < 8; press += 1) offset = windFrom(offset, 1);
    expect(offset).toBeCloseTo(-WIND_CAP_TURNS * TURN, 9);
  });

  it("always ends at rest, whatever it started from", () => {
    for (const from of [-WIND_CAP_TURNS * TURN, -1, 0.4, WIND_CAP_TURNS * TURN]) {
      expect(windLeft(from, WIND_MS)).toBe(0);
      expect(windLeft(from, WIND_MS * 2)).toBe(0);
    }
  });

  it("starts where it was handed over, so a press does not jump the tape", () => {
    const from = -1.25;
    expect(windLeft(from, 0)).toBe(from);
  });
});

describe("the shape of a wind", () => {
  it("never goes backwards and lands exactly on its travel", () => {
    let previous = 0;
    for (let step = 0; step <= 200; step += 1) {
      const value = windCurve(step / 200);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-12);
      previous = value;
    }
    expect(windCurve(1)).toBe(1);
    expect(windCurve(0)).toBe(0);
  });

  it("holds a beat in the middle, where the tape does not move at all", () => {
    // A twentieth of the wind either side of the middle travels nothing: that is the weight.
    const before = windCurve(0.4);
    const middle = windCurve(0.45);
    const after = windCurve(0.5);
    expect(middle).toBe(before);
    expect(after).toBe(middle);
  });

  it("does most of its travel before the beat, so the landing is short", () => {
    expect(windCurve(0.33)).toBeGreaterThan(0.6);
    expect(windCurve(1) - windCurve(0.52)).toBeLessThan(0.4);
  });
});

describe("a press during a wind", () => {
  const at = 1_000_000;

  it("starts a fresh run when nothing is winding", () => {
    const wind = extendWind(null, 1, at);
    expect(wind.from).toBeCloseTo(windFrom(0, 1), 9);
    expect(wind.startedAt).toBe(at);
    expect(wind.duration).toBe(WIND_MS);
  });

  it("keeps the clock it started on instead of restarting", () => {
    const first = extendWind(null, 1, at);
    const second = extendWind(first, 1, at + 100);
    expect(second.startedAt).toBe(first.startedAt);
  });

  it("adds the step to the distance still to travel, not to a second run", () => {
    const first = extendWind(null, 1, at);
    const left = windLeft(first.from, 100, first.duration);
    const second = extendWind(first, 1, at + 100);
    expect(second.from).toBeCloseTo(windFrom(left, 1), 9);
    expect(Math.abs(second.from)).toBeGreaterThan(Math.abs(left));
  });

  it("still lands at rest after a run of presses", () => {
    let wind = extendWind(null, 1, at);
    for (let press = 1; press < 6; press += 1) wind = extendWind(wind, 1, at + press * 40);
    expect(windLeft(wind.from, wind.duration, wind.duration)).toBe(0);
    expect(Math.abs(wind.from)).toBeLessThanOrEqual(WIND_CAP_TURNS * TURN + 1e-9);
  });

  it("starts a new run once the last one has finished", () => {
    const first = extendWind(null, 1, at);
    const later = extendWind(first, 1, at + WIND_MS + 50);
    expect(later.startedAt).toBe(at + WIND_MS + 50);
    expect(later.duration).toBe(WIND_MS);
  });
});
