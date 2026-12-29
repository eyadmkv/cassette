import { describe, expect, it } from "vitest";
import type { Track } from "../playback";
import type { LyricLine, LyricsResult } from "./provider";
import {
  judgeCandidate,
  readLyricsSourceChoice,
  recommendSource,
  writeLyricsSourceChoice,
  type LyricsCandidate,
} from "./sources";

const TRACK: Track = {
  id: "spotify:track:meet",
  title: "Meet Me Halfway",
  artist: "Black Eyed Peas",
  album: "The E.N.D.",
  durationMs: 264_000,
  isrc: "USUM70912345",
};

function lines(count: number, stepMs = 4_000, words = false): LyricLine[] {
  return Array.from({ length: count }, (_, index) => ({
    text: `line ${index + 1}`,
    startMs: index * stepMs,
    endMs: index * stepMs + stepMs,
    words: words ? [{ text: "line", startMs: index * stepMs, endMs: index * stepMs + 500 }] : [],
  }));
}

function candidate(
  provider: LyricsCandidate["provider"],
  overrides: Partial<LyricsResult> = {},
  sheet: LyricLine[] = lines(30),
): LyricsCandidate {
  const result: LyricsResult = {
    source: provider,
    sourceHref: "https://example.com",
    format: "lrc",
    lyrics: "",
    durationSeconds: TRACK.durationMs / 1000,
    provider,
    lines: sheet,
    ...overrides,
  };
  return { provider, result, lines: sheet };
}

describe("judging a lyrics source", () => {
  it("prefers a timed sheet to an untimed one", () => {
    const timed = judgeCandidate(TRACK, candidate("LRCLIB"));
    const untimed = judgeCandidate(TRACK, candidate("Unison", { format: "plain" }, lines(30).map((line) => ({ ...line, startMs: 0, endMs: 0, words: [] }))));

    expect(timed.timed).toBe(true);
    expect(untimed.timed).toBe(false);
    expect(timed.score).toBeGreaterThan(untimed.score);
  });

  it("prefers the sheet whose length matches the recording over one from another version", () => {
    const same = judgeCandidate(TRACK, candidate("LRCLIB"));
    const live = judgeCandidate(TRACK, candidate("lrc.red", { durationSeconds: 312 }));

    expect(same.score).toBeGreaterThan(live.score);
    expect(live.reason).toContain("another version");
  });

  it("treats a matching ISRC as the strongest single fact", () => {
    const wrongVersionButIsrc = judgeCandidate(
      TRACK,
      candidate("LyricsPlus", { durationSeconds: 300, isrc: TRACK.isrc }),
    );
    const rightLengthNoIsrc = judgeCandidate(TRACK, candidate("LRCLIB", { isrc: null }));

    expect(wrongVersionButIsrc.isrcMatch).toBe(true);
    expect(wrongVersionButIsrc.score).toBeGreaterThan(rightLengthNoIsrc.score);
  });

  it("notices a sheet whose last line lands well before the song ends", () => {
    const short = judgeCandidate(TRACK, candidate("BiniLyrics", {}, lines(6)));
    const full = judgeCandidate(TRACK, candidate("LRCLIB", {}, lines(40)));

    expect(short.reason).toContain("before the song ends");
    expect(full.score).toBeGreaterThan(short.score);
  });
});

describe("recommending one", () => {
  it("names the winner in one sentence and keeps the reasons in the list under it", () => {
    const verdict = recommendSource(TRACK, [
      candidate("Unison", { format: "plain" }, lines(30).map((line) => ({ ...line, startMs: 0, endMs: 0, words: [] }))),
      candidate("LRCLIB"),
    ]);

    expect(verdict.best?.provider).toBe("LRCLIB");
    expect(verdict.summary).toBe("LRCLIB has the better sheet for this track.");
    // The reason is not repeated in the sentence: it is the row's job.
    expect(verdict.ranked.find((entry) => entry.provider === "LRCLIB")?.reason).toContain("timed");
  });

  it("says when two sources are equally good rather than inventing a winner", () => {
    const verdict = recommendSource(TRACK, [candidate("LRCLIB"), candidate("lrc.red")]);

    expect(verdict.summary).toContain("equally good");
  });

  it("says plainly when nothing answered", () => {
    expect(recommendSource(TRACK, []).summary).toContain("No source answered");
  });
});

describe("the chosen source", () => {
  const providers = ["LRCLIB", "lrc.red"] as const;

  it("remembers a choice and clears it back to automatic", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    } as unknown as Storage;

    writeLyricsSourceChoice("lrc.red", storage);
    expect(readLyricsSourceChoice(providers, storage)).toBe("lrc.red");
    writeLyricsSourceChoice("auto", storage);
    expect(readLyricsSourceChoice(providers, storage)).toBe("auto");
  });

  it("reads a source that no longer exists as automatic", () => {
    const storage = {
      getItem: () => "KuGou",
      setItem: () => undefined,
      removeItem: () => undefined,
    } as unknown as Storage;

    expect(readLyricsSourceChoice(providers, storage)).toBe("auto");
  });
});
