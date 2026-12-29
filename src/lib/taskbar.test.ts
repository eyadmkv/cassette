import { describe, expect, it } from "vitest";
import { sameTaskbarRow, taskbarAction, taskbarRow } from "./taskbar";
import type { Track } from "./playback";

const track: Track = {
  id: "spotify:track:1",
  title: "Window Seat",
  artist: "The Paper Lanterns",
  album: "Night Buses",
  durationMs: 200_000,
};

const snapshot = (patch: Partial<Parameters<typeof taskbarRow>[0]> = {}) => ({
  connection: "ready" as const,
  playing: false,
  track: null,
  ...patch,
});

describe("the taskbar's transport row", () => {
  it("draws no row at all until the engine is ready", () => {
    // A greyed button still asks to be clicked; a button that is not there cannot be.
    expect(taskbarRow(snapshot({ connection: "connecting" })).visible).toBe(false);
    expect(taskbarRow(snapshot({ connection: "signed-out" })).visible).toBe(false);
    expect(taskbarRow(snapshot({ connection: "error", track })).visible).toBe(false);
    expect(taskbarRow(snapshot({ connection: "ready" })).visible).toBe(true);
  });

  it("says what is playing on the row's tooltip", () => {
    expect(taskbarRow(snapshot({ track })).tooltip).toBe("Window Seat — The Paper Lanterns");
    // Nothing playing, or a track with no name: the row still needs a line.
    expect(taskbarRow(snapshot()).tooltip).toBe("Cassette");
  });

  it("draws a pause glyph while playing and a play glyph while paused", () => {
    expect(taskbarRow(snapshot({ playing: true, track })).playing).toBe(true);
    expect(taskbarRow(snapshot({ playing: false, track })).playing).toBe(false);
  });

  it("asks the transport for the same actions the tray window asks for", () => {
    expect(taskbarAction("previous")).toEqual({ kind: "previous" });
    expect(taskbarAction("toggle")).toEqual({ kind: "toggle" });
    expect(taskbarAction("next")).toEqual({ kind: "next" });
  });

  it("leaves the shell alone when the clock moves and the row would not change", () => {
    const a = taskbarRow(snapshot({ track }));
    const b = taskbarRow(snapshot({ track }));
    expect(sameTaskbarRow(a, b)).toBe(true);
    // Every field that changes what is drawn does break the equality.
    expect(sameTaskbarRow(a, { ...a, playing: true })).toBe(false);
    expect(sameTaskbarRow(a, { ...a, visible: false })).toBe(false);
    expect(sameTaskbarRow(a, { ...a, tooltip: "Other — Someone" })).toBe(false);
  });
});
