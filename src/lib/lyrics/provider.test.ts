import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchLyricsProvider } from "../native";
import { fetchLyrics, LYRICS_PROVIDER_ORDER, LYRICS_WALK_BUDGET_MS, parseLyrics, matchesTrack } from "./provider";

vi.mock("../native", () => ({ fetchLyricsProvider: vi.fn() }));

const result = (format: string, lyrics: string) => ({
  source: "test",
  sourceHref: "https://example.org",
  format,
  lyrics,
});

describe("lyrics fallback contract", () => {
  it("asks lrc.red first, keeps the public-provider order behind it, and omits credentialed Genius", () => {
    // lrc.red leads because it answers with word timing, which is what lets the sheet light the
    // word being sung. LRCLIB is the fallback behind it.
    expect(LYRICS_PROVIDER_ORDER).toEqual([
      "lrc.red",
      "LRCLIB",
      "BiniLyrics",
      "LyricsPlus",
      "Unison",
      "BetterLyrics",
      "BetterLyrics Portato",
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

const track = { id: "spotify:track:1", title: "Creep", artist: "Radiohead", album: "", durationMs: 238000 };
const answer = (title: string, artist: string, format = "lrc") => ({
  ...result(format, format === "lrc" ? "[00:01.00]words" : "words"),
  title,
  artist,
});

describe("lyrics matching", () => {
  beforeEach(() => vi.mocked(fetchLyricsProvider).mockReset().mockResolvedValue(null));

  it.each([
    ["Creep", "Creep - 2011 Remaster", true],
    ["Creep", "Creep (feat. Someone) - Live at Reading", true],
    ["Creep", "Creep [1993]", true],
    ["6 ft Under", "6 ft Deep", false],
    ["Song", "Song - Live and Let Die", false],
    ["Song", "Song (Mono No Aware)", false],
    ["Song", "Song feat. Someone - Remix", false],
    ["?", "!", false],
  ])("compares %s with %s", async (title, found, matches) => {
    vi.mocked(fetchLyricsProvider).mockResolvedValueOnce(answer(found, "Radiohead"));
    expect((await fetchLyrics({ ...track, title })) !== null).toBe(matches);
  });

  it.each([
    ["Tyler, The Creator", true],
    ["Tyler, The Creator, Frank Ocean", true],
    ["Tyler", false],
  ])("keeps a comma inside the first artist's name: %s", async (found, matches) => {
    vi.mocked(fetchLyricsProvider).mockResolvedValueOnce(answer("Creep", found));
    const wanted = { ...track, artist: "Tyler, The Creator, Frank Ocean", primaryArtist: "Tyler, The Creator" };
    expect((await fetchLyrics(wanted)) !== null).toBe(matches);
  });
});

describe("lyrics walk budget", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.mocked(fetchLyricsProvider).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  const slow = <T>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

  it("stops at the budget, in the middle of a provider, and starts no other", async () => {
    vi.mocked(fetchLyricsProvider).mockImplementation(() => slow(null, 4000));
    const done = vi.fn();
    void fetchLyrics(track).then(done);
    await vi.advanceTimersByTimeAsync(LYRICS_WALK_BUDGET_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledWith(null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLyricsProvider).toHaveBeenCalledTimes(4);
  });

  it("returns held plain lyrics when a provider is still running at the budget", async () => {
    vi.mocked(fetchLyricsProvider)
      .mockImplementation(() => slow(null, 4000))
      .mockImplementationOnce(() => slow(answer("Creep", "Radiohead", "plain"), 1000));
    const found = fetchLyrics(track);
    await vi.advanceTimersByTimeAsync(LYRICS_WALK_BUDGET_MS);
    await expect(found).resolves.toMatchObject({ format: "plain", lyrics: "words" });
  });

  it("returns held plain lyrics when a provider resolves at the walk deadline", async () => {
    vi.mocked(fetchLyricsProvider)
      .mockImplementation(() => slow(null, 4000))
      .mockImplementationOnce(() => slow(answer("Creep", "Radiohead", "plain"), LYRICS_WALK_BUDGET_MS));
    const found = fetchLyrics(track);
    await vi.advanceTimersByTimeAsync(LYRICS_WALK_BUDGET_MS);
    await expect(found).resolves.toMatchObject({ format: "plain", lyrics: "words" });
  });
});

describe("matchesTrack with a document that names nothing", () => {
  const track = {
    id: "spotify:track:1",
    title: "Creep",
    artist: "Radiohead",
    album: "Pablo Honey",
    durationMs: 238_000,
  };
  const nameless = { source: "BetterLyrics", sourceHref: "", format: "ttml", lyrics: "", title: null, artist: null };

  it("accepts Apple's TTML when its own duration is the track's", () => {
    expect(matchesTrack({ ...nameless, durationSeconds: 239 }, track, "BetterLyrics")).toBe(true);
    expect(matchesTrack({ ...nameless, durationSeconds: 253 }, track, "BetterLyrics Portato")).toBe(true);
  });

  it("rejects it when the duration is further off than the tolerance", () => {
    expect(matchesTrack({ ...nameless, durationSeconds: 254 }, track, "BetterLyrics")).toBe(false);
    expect(matchesTrack({ ...nameless, durationSeconds: 2 }, track, "BetterLyrics")).toBe(false);
  });

  it("rejects it when the document carries no duration", () => {
    expect(matchesTrack({ ...nameless }, track, "BetterLyrics")).toBe(false);
    expect(matchesTrack({ ...nameless, durationSeconds: null }, track, "BetterLyrics")).toBe(false);
  });

  it("still needs a name from any other provider", () => {
    expect(matchesTrack({ ...nameless, durationSeconds: 238 }, track, "LRCLIB")).toBe(false);
    expect(matchesTrack({ ...nameless, durationSeconds: 238 }, track)).toBe(false);
  });
});

describe("stage directions", () => {
  const sheet = [
    "[00:29.44]<00:29.44>جواك <00:30.00>كتير",
    "[00:33.06]<00:33.06>(صوت) <00:34.76>",
    "[00:35.07]<00:35.07>جوايا <00:35.63>بيقُلي",
  ].join("\n");

  it("drops a line that is only a parenthesised aside", () => {
    const lines = parseLyrics({ source: "lrc.red", sourceHref: "", format: "lrc", lyrics: sheet });
    expect(lines.map((line) => line.text)).toEqual(["جواك كتير", "جوايا بيقُلي"]);
  });

  it("keeps a lyric that opens with a bracket but is not only one", () => {
    const lines = parseLyrics({
      source: "lrc.red", sourceHref: "", format: "lrc",
      lyrics: "[00:10.00](I can't get no) satisfaction\n[00:14.00](oh oh)",
    });
    // A backing vocal in brackets is part of the lyric, not a direction: only a single
    // bracketed word is dropped.
    expect(lines.map((line) => line.text)).toEqual(["(I can't get no) satisfaction", "(oh oh)"]);
  });
});
