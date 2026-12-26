import { describe, expect, it } from "vitest";
import {
  angleDelta,
  angleOf,
  clamp01,
  dragValue,
  knobAngle,
  readoutVisible,
  stepValue,
  KNOB_SWEEP,
} from "./knob";

describe("a rotary control", () => {
  it("puts straight up at zero degrees and right at ninety", () => {
    expect(angleOf(0, -10)).toBeCloseTo(0);
    expect(angleOf(10, 0)).toBeCloseTo(90);
    expect(angleOf(0, 10)).toBeCloseTo(180);
    expect(angleOf(-10, 0)).toBeCloseTo(-90);
  });

  it("takes the shortest way round the circle", () => {
    expect(angleDelta(170, -170)).toBeCloseTo(20);
    expect(angleDelta(-170, 170)).toBeCloseTo(-20);
    expect(angleDelta(0, 90)).toBeCloseTo(90);
  });

  it("moves the value by the sweep, not by where the pointer is", () => {
    // A quarter turn adds a quarter of the range.
    expect(dragValue(0.5, 0, KNOB_SWEEP / 4)).toBeCloseTo(0.75);
    expect(dragValue(0.5, 0, -KNOB_SWEEP / 4)).toBeCloseTo(0.25);
    // A whole sweep, accumulated the way a real drag arrives: one small move at a time.
    let value = 0;
    let angle = 0;
    for (let step = 1; step <= 27; step += 1) {
      value = dragValue(value, angle, step * 10);
      angle = step * 10;
    }
    expect(value).toBeCloseTo(1);
  });

  it("does not jump when the drag starts away from the pointer", () => {
    // Grabbing the knob at the top while it sits at a third: nothing moves yet.
    expect(dragValue(1 / 3, 0, 0)).toBeCloseTo(1 / 3);
  });

  it("clamps at both ends", () => {
    expect(dragValue(0.9, 0, 135)).toBe(1);
    expect(dragValue(0.1, 0, -135)).toBe(0);
    expect(clamp01(-3)).toBe(0);
    expect(clamp01(3)).toBe(1);
  });

  it("draws the pointer where the value says", () => {
    expect(knobAngle(0.5)).toBeCloseTo(0);
    expect(knobAngle(0)).toBeCloseTo(-135);
    expect(knobAngle(1)).toBeCloseTo(135);
  });

  it("shows the number while turning and settles back afterwards", () => {
    expect(readoutVisible(true, 0, 1_000)).toBe(true);
    expect(readoutVisible(false, 0, 1_000)).toBe(false);
    expect(readoutVisible(false, 1_000, 1_500)).toBe(true);
    expect(readoutVisible(false, 1_000, 2_400)).toBe(false);
  });

  it("steps with the keyboard and stops at the ends", () => {
    expect(stepValue(0.5, 1)).toBeCloseTo(0.55);
    expect(stepValue(0.5, -1)).toBeCloseTo(0.45);
    expect(stepValue(0.99, 5)).toBe(1);
    expect(stepValue(0.01, -5)).toBe(0);
  });
});
