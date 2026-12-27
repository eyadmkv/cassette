import { describe, expect, it } from "vitest";
import { LYRICS_PROVIDER_ORDER, parseLyrics } from "./provider";

const result = (format: string, lyrics: string) => ({
  source: "test",
  sourceHref: "https://example.org",
  format,
  lyrics,
});

describe("lyrics fallback contract", () => {
  it("keeps the requested public-provider order and omits credentialed Genius", () => {
    expect(LYRICS_PROVIDER_ORDER).toEqual([
      "lrc.red",
      "BiniLyrics",
      "BetterLyrics",
      "BetterLyrics Portato",
      "LyricsPlus",
      "Unison",
      "LRCLIB",
    ]);
  });

  it("parses line-timed LRC and keeps line timestamps", () => {
    const lines = parseLyrics(result("lrc", "[00:01.25]First line\n[00:03.00]Second line"));
    expect(lines.map((line) => [line.text, line.startMs])).toEqual([
      ["First line", 1250],
      ["Second line", 3000],
    ]);
    expect(lines[0].endMs).toBe(3000);
  });

  it("parses word timestamps inside LRC lines", () => {
    const lines = parseLyrics(result("lrc", "[00:01.00]<00:01.00>Hello <00:01.50>world"));
    expect(lines[0].words.map((word) => [word.text, word.startMs])).toEqual([
      ["Hello", 1000],
      ["world", 1500],
    ]);
  });

  it("parses QRC word spans", () => {
    const lines = parseLyrics(result("qrc", "{1000,250}Hello {1250,400}world"));
    expect(lines).toHaveLength(1);
    expect(lines[0].words.map((word) => [word.text, word.startMs, word.endMs])).toEqual([
      ["Hello", 1000, 1250],
      ["world", 1250, 1650],
    ]);
  });

  it("parses LyricsPlus V2 tokens", () => {
    const lines = parseLyrics(result("lyricsplus-v2", JSON.stringify([
      { time: 800, duration: 700, text: "hello world", syllabus: [
        { time: 800, duration: 300, text: "hello" },
        { time: 1100, duration: 400, text: "world" },
      ] },
    ])));
    expect(lines[0].startMs).toBe(800);
    expect(lines[0].words.map((word) => word.text)).toEqual(["hello", "world"]);
  });
});
