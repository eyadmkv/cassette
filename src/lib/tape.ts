/**
 * The tape on the deck.
 *
 * The reels used to be a picture: the pack's radius followed the position, and the hubs turned
 * at a rate of their own whether the tape was moving or not. These are the numbers behind making
 * the object behave like the tape it is drawn as.
 *
 * Everything here is a pure function of the position the deck already reads, so the reels cannot
 * drift from the position bar, cannot be left somewhere by an animation that never finished, and
 * do not move at all when the position does not. Nothing in here knows what a track is, and
 * nothing in here changes what plays.
 */

/** Radius of an empty hub, in the cassette's own units (the deck draws it in a 600x382 box). */
export const HUB_RADIUS = 30;

/** Radius of a hub wound to the end of the side. */
export const FULL_RADIUS = 74;

/**
 * Turns a hub makes over a whole side.
 *
 * A real C-90 turns something like twelve hundred times a side, which on a screen is a blur and
 * a strobing moire. This is the count that reads as winding: fast enough to see the spokes move,
 * slow enough that the eye can follow one. It is tuned against stills and a capture, not against
 * the maths, because the maths says the true count and the true count is unwatchable.
 */
export const TURNS_PER_SIDE = 18;

const TURN = Math.PI * 2;
const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Tape area is proportional to time, so the radius follows a square root. */
export function packRadius(share: number): number {
  const s = clamp01(share);
  return Math.sqrt(HUB_RADIUS ** 2 + s * (FULL_RADIUS ** 2 - HUB_RADIUS ** 2));
}

/**
 * The two hubs' angles for a position, in radians, both turning the way the tape runs.
 *
 * A hub's angle is the tape's length over its radius, integrated from empty to where the pack is
 * now, and that integral solves to something proportional to (r - HUB). It is why neither reel
 * turns at a steady rate: the hub holding the small pack turns fast and the full one turns slow,
 * the way the two reels of a real cassette visibly differ. The supply reel is the take-up reel's
 * mirror, so it starts full and slow and ends empty and fast.
 *
 * Both angles grow as the position advances, which is what gives the deck its directions for
 * free: playing forward turns them one way, seeking back turns them the other, and a position
 * that is not moving turns them not at all.
 */
export function reelAngles(progress: number): { supply: number; takeUp: number } {
  const p = clamp01(progress);
  const perUnit = (TURNS_PER_SIDE * TURN) / (FULL_RADIUS - HUB_RADIUS);
  return {
    supply: perUnit * (FULL_RADIUS - packRadius(1 - p)),
    takeUp: perUnit * (packRadius(p) - HUB_RADIUS),
  };
}

/** How long a skip's wind lasts. Short: it is a step to the next track, not a rewind. */
export const WIND_MS = 420;

/** How far one skip turns the hubs. Half a turn reads as a wind; a whole side would blur. */
export const WIND_TURN = 0.55;

/** The most a run of presses can wind. Five presses in a row are one wind, not five. */
export const WIND_CAP_TURNS = 1.3;

/**
 * The shape of a wind: the tape spins up, holds for a beat, then lands.
 *
 * The beat is the whole reason this is not one eased curve. A step that goes straight from one
 * angle to the other reads as a picture sliding; the pause in the middle is what gives the object
 * mass, the way a tonearm's lift does. It is short - a fifth of the wind - because a pause in a
 * desktop player stops being weight and starts being a stall.
 */
const SPIN_END = 0.34;
const HOLD_END = 0.52;
const SPIN_SHARE = 0.62;

/** How far through its travel a wind is, `t` being 0 to 1 of its duration. Flat in the middle. */
export function windCurve(t: number): number {
  if (!(t > 0)) return 0;
  if (t >= 1) return 1;
  if (t < SPIN_END) {
    const u = t / SPIN_END;
    return SPIN_SHARE * (1 - (1 - u) ** 3);
  }
  // The beat: the tape is where it is, and the next frame will not move it either.
  if (t < HOLD_END) return SPIN_SHARE;
  const u = (t - HOLD_END) / (1 - HOLD_END);
  return SPIN_SHARE + (1 - SPIN_SHARE) * (1 - (1 - u) ** 2);
}

/** A wind that is running: how far it has to go, when it started, and how long it runs for. */
export type Wind = { from: number; startedAt: number; duration: number };

/**
 * The offset a step leaves the hubs at, given the offset still running.
 *
 * The offset is what the tape is doing on top of where the position says it is, and it always
 * decays to nothing, so the tape's resting place is the position's and a wind can never leave it
 * somewhere else.
 *
 * The sign runs against the direction of travel on purpose. The offset sits below the resting
 * angle for a step forward and above it for a step back, so that decaying towards the resting
 * angle reads as the hub turning forward and as it turning back.
 */
export function windFrom(current: number, direction: 1 | -1): number {
  const next = current - direction * WIND_TURN * TURN;
  const cap = WIND_CAP_TURNS * TURN;
  return Math.max(-cap, Math.min(cap, next));
}

/** How much of that offset is left `elapsed` ms into a wind. */
export function windLeft(from: number, elapsed: number, duration = WIND_MS): number {
  const t = duration > 0 ? Math.min(1, Math.max(0, elapsed / duration)) : 1;
  if (t >= 1) return 0;
  return from * (1 - windCurve(t));
}

/**
 * A press while the tape is winding.
 *
 * The state has already committed - the new track is playing before this is called - so this is
 * only ever about the object. A press extends the run that is already going: it keeps the clock
 * it started on, takes the distance still to travel, and adds this step to it. Nothing restarts,
 * nothing queues, and the tape still lands exactly on the position's own angle, which is why
 * five presses in a row leave it in the right place rather than in a pile.
 */
export function extendWind(wind: Wind | null, direction: 1 | -1, now: number): Wind {
  const elapsed = wind ? now - wind.startedAt : 0;
  const running = wind && elapsed < wind.duration;
  const left = running ? windLeft(wind!.from, elapsed, wind!.duration) : 0;
  const next = windFrom(left, direction);
  if (!running || !wind) return { from: next, startedAt: now, duration: WIND_MS };
  // The same rate it was already winding at, so the extra distance takes extra time instead of
  // the whole run jumping to a new speed.
  const rate = Math.abs(wind.from) / wind.duration;
  const added = Math.abs(next) - Math.abs(left);
  const extra = rate > 0 ? Math.max(0, added) / rate : 0;
  return { from: next, startedAt: wind.startedAt, duration: elapsed + (wind.duration - elapsed) + extra };
}
