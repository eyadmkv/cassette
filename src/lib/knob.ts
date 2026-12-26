/**
 * A rotary control, as arithmetic.
 *
 * A real knob turns; it does not jump to wherever the pointer landed. So a drag is
 * measured as the change of angle since the drag started, and the value moves by that
 * much of the knob's sweep. None of this touches the DOM, so it can be tested.
 */

/** A knob sweeps 270 degrees, leaving the bottom quarter open like a real one. */
export const KNOB_SWEEP = 270;

export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Degrees clockwise from straight up, in -180..180. */
export function angleOf(dx: number, dy: number): number {
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

/** The shortest way round from one angle to another, in -180..180. */
export function angleDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/** The value reached by dragging from one angle to another. */
export function dragValue(startValue: number, startAngle: number, angle: number): number {
  return clamp01(startValue + angleDelta(startAngle, angle) / KNOB_SWEEP);
}

/** Where the knob's pointer sits, in degrees from straight up. */
export function knobAngle(value: number): number {
  return (clamp01(value) - 0.5) * KNOB_SWEEP;
}

/** A step, for the arrow keys. */
export function stepValue(value: number, steps: number, step = 0.05): number {
  return clamp01(value + steps * step);
}

/** How long the number stays up after the last change. */
export const READOUT_HOLD_MS = 1_200;

/**
 * The strip stays quiet: the number shows while the knob is being turned and for a
 * moment after, then the dial speaks for itself again.
 */
export function readoutVisible(
  turning: boolean,
  changedAt: number,
  now: number,
  holdMs = READOUT_HOLD_MS,
): boolean {
  if (turning) return true;
  if (changedAt <= 0) return false;
  return now - changedAt <= holdMs;
}
