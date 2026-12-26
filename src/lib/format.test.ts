import { describe, expect, it } from "vitest";
import { formatRelease, formatTime, plural } from "./format";

describe("times", () => {
  it("formats a position", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65_000)).toBe("1:05");
    expect(formatTime(Number.NaN)).toBe("0:00");
  });
});

describe("release dates", () => {
  it("shows only what Spotify knows", () => {
    expect(formatRelease("2024", "year")).toBe("2024");
    expect(formatRelease("2024-07", "month")).toBe("July 2024");
    expect(formatRelease("2024-07-01", "day")).toBe("1 July 2024");
    expect(formatRelease(undefined)).toBeUndefined();
  });

  it("does not shift a calendar date across a timezone boundary", () => {
    // A full ISO timestamp would be midnight UTC and print as 30 June west of
    // Greenwich; Spotify sends a calendar date and it must stay on the 1st.
    expect(formatRelease("2024-07-01", "day")).toContain("1 July 2024");
    expect(formatRelease("2024-01-01", "day")).toBe("1 January 2024");
  });
});

describe("counts", () => {
  it("pluralises", () => {
    expect(plural(1, "track")).toBe("1 track");
    expect(plural(3, "track")).toBe("3 tracks");
  });
});
