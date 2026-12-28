import { describe, expect, it } from "vitest";
import type { Album } from "./spotify/types";
import { buildCrate } from "./crate";
import {
  clampFront,
  crateHeight,
  crateRun,
  frontLetter,
  railState,
  railTarget,
  runFor,
  sleeveFor,
  slotsFor,
  CRATE_CLEAR_TOP,
  CRATE_FLOOR_AIR,
  CRATE_LIP,
  CRATE_WALL,
  STRIP,
} from "./crate-layout";

const album = (id: string, artist: string, trackCount = 10): Album => ({
  id,
  uri: `spotify:album:${id}`,
  name: `Record ${id}`,
  artists: artist,
  totalTracks: trackCount,
});

describe("crate geometry", () => {
  it("sizes the sleeve so the crate fills the deck it stands on", () => {
    // 1440x790 with a 56px header leaves a deck of 654; 900x640 leaves 504.
    const big = sleeveFor(654);
    const small = sleeveFor(504);
    // The box takes the deck less its own walls and a little air, so it stands on the deck
    // instead of floating in a third of it with floor underneath.
    expect(big).toBe(560);
    expect(small).toBe(432);
    expect(crateHeight(big)).toBe(big + CRATE_WALL + CRATE_CLEAR_TOP + CRATE_LIP);
    expect(654 - crateHeight(big)).toBeGreaterThanOrEqual(CRATE_FLOOR_AIR);
    expect(654 - crateHeight(big)).toBeLessThan(120);
    expect(504 - crateHeight(small)).toBe(CRATE_FLOOR_AIR);
  });

  it("never lets the sleeve fall below the floor or rise above the ceiling", () => {
    expect(sleeveFor(200)).toBe(200);
    expect(sleeveFor(2000)).toBe(560);
  });

  it("counts the slots the cavity holds", () => {
    // The spec's own numbers: 19 at 1440, 11 at 900.
    expect(slotsFor(1324, 277)).toBe(19);
    expect(slotsFor(784, 208)).toBe(11);
    // A cavity narrower than the sleeve still shows the front record.
    expect(slotsFor(100, 277)).toBe(1);
  });

  it("fans the run out at one strip per item: a record covers a sleeve, a divider only a tab", () => {
    const crate = buildCrate([album("1", "Autechre"), album("2", "Boards of Canada"), album("3", "Caribou")]);
    const run = crateRun(crate);
    // The front is a record (index 0 is the A divider, so a real flip lands on the artist).
    const entries = runFor(run, clampFront(run, 0), 4, 277);
    expect(entries[0]).toMatchObject({ x: 0, width: 277, front: true });
    expect(entries[0].item.kind).toBe("artist");
    // A divider is a 56px tab standing on the first record of its letter: it shares that
    // record's slot instead of taking one of its own, so it opens no column of bare wall.
    expect(entries[1]).toMatchObject({ x: 277, width: 277, front: false });
    expect(entries[1].item.kind).toBe("artist");
    // The tab follows the record it stands on, so the record cannot paint over it.
    expect(entries[2]).toMatchObject({ x: 277, width: STRIP, front: false });
    expect(entries[2].item.kind).toBe("letter");
    expect(entries[3]).toMatchObject({ x: 277 + STRIP, width: 277, front: false });
    expect(entries[3].item.kind).toBe("artist");
  });

  it("stops the run at the last item instead of stretching to fill", () => {
    const crate = buildCrate([album("1", "Autechre")]);
    const run = crateRun(crate);
    // One record and its tab, and the tab belongs to the record the run opens on: a divider
    // standing on the front record would be a tab printed across the only art on show.
    expect(runFor(run, 0, 19, 277)).toHaveLength(1);
  });

  it("clamps a flip at both ends of the run", () => {
    const crate = buildCrate([album("1", "Autechre"), album("2", "Boards of Canada")]);
    const run = crateRun(crate);
    // The front is always a record: index 0 is the A divider, so a flip to the start lands on
    // the first artist.
    expect(clampFront(run, -5)).toBe(1);
    expect(clampFront(run, 999)).toBe(run.length - 1);
    expect(clampFront([], 3)).toBe(0);
  });

  it("gives a divider its own slot, so it costs one of them", () => {
    const crate = buildCrate([album("1", "Autechre"), album("2", "Boards of Canada"), album("3", "Caribou")]);
    const run = crateRun(crate);
    // A divider, an artist, a divider, an artist, a divider, an artist.
    expect(run.map((item) => item.kind)).toEqual(["letter", "artist", "letter", "artist", "letter", "artist"]);
  });

  it("follows the front record's letter, not the last click", () => {
    const crate = buildCrate([album("1", "Autechre"), album("2", "Boards of Canada")]);
    const run = crateRun(crate);
    expect(frontLetter(run, 0)).toBe("A");
    expect(frontLetter(run, 2)).toBe("B");
  });

  it("keeps a group with records partial and an uncounted group unknown", () => {
    const letters = { A: { count: 2, firstIndex: 0 } };
    expect(railState(letters, "complete", "A", "A")).toBe("match");
    expect(railState(letters, "indexing", "A", null)).toBe("partial");
    expect(railState(letters, "indexing", "B", null)).toBe("unknown");
    expect(railState(letters, "complete", "B", null)).toBe("empty");
  });

  it("lands the rail on the divider the letter opens with", () => {
    const crate = buildCrate([album("1", "Autechre"), album("2", "Boards of Canada")]);
    const run = crateRun(crate);
    expect(railTarget(run, "B")).toBe(2);
    expect(railTarget(run, "Q")).toBeNull();
  });
});
