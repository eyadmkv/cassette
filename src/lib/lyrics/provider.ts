import { fetchLyricsProvider, type LyricsProvider, type LyricsProviderResult } from "../native";
import type { Track } from "../playback";

export type LyricWord = { text: string; startMs: number; endMs: number };
export type LyricLine = { text: string; startMs: number; endMs: number; words: LyricWord[] };
export type LyricsResult = LyricsProviderResult & { lines: LyricLine[] };

export const LYRICS_PROVIDER_ORDER: readonly LyricsProvider[] = [
  "LRCLIB",
  "lrc.red",
  "BiniLyrics",
  "LyricsPlus",
  "Unison",
  "BetterLyrics",
  "BetterLyrics Portato",
  // KuGou is omitted: verified HTTPS search returned no matchable candidate.
];

const normalize = (value: string): string => value
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim()
  .replace(/\s+/g, " ");

const parseTime = (value: string | null | undefined): number | undefined => {
  if (!value) return undefined;
  const trimmed = value.trim();
  const seconds = trimmed.match(/^(\d+(?:\.\d+)?)s$/i);
  if (seconds) return Number(seconds[1]) * 1000;
  const bareSeconds = trimmed.match(/^(\d+(?:\.\d+)?)$/);
  if (bareSeconds) return Number(bareSeconds[1]) * 1000;
  const ms = trimmed.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (ms) return Number(ms[1]);
  const parts = trimmed.split(":").map(Number);
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  }
  if (parts.length === 2 && parts.every(Number.isFinite)) {
    return (parts[0] * 60 + parts[1]) * 1000;
  }
  return undefined;
};

const toLines = (lines: LyricLine[]): LyricLine[] => {
  const sorted = lines
    .filter((line) => line.text.trim())
    .sort((a, b) => a.startMs - b.startMs);
  return sorted.map((line, index) => {
    const nextStart = sorted[index + 1]?.startMs;
    const endMs = line.endMs > line.startMs
      ? line.endMs
      : nextStart && nextStart > line.startMs ? nextStart : line.startMs + 4000;
    const words = line.words
      .filter((word) => word.text.trim())
      .sort((a, b) => a.startMs - b.startMs)
      .map((word, wordIndex, all) => ({
        ...word,
        endMs: word.endMs > word.startMs
          ? word.endMs
          : all[wordIndex + 1]?.startMs ?? endMs,
      }));
    return { ...line, endMs, words };
  });
};

function parseLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const lineTimes = [...rawLine.matchAll(/^\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\]/g)]
      .map((match) => parseTime(match[1]))
      .filter((time): time is number => time !== undefined);
    const content = rawLine.replace(/^(?:\[\d{1,2}:\d{2}(?:\.\d{1,3})?\])+/, "").trim();
    if (!content || /^\[[a-z]+:/i.test(content)) continue;
    const wordMarks = [...content.matchAll(/<((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d{1,3})?)>/g)];
    const words: LyricWord[] = [];
    if (wordMarks.length) {
      wordMarks.forEach((mark, index) => {
        const begin = (mark.index ?? 0) + mark[0].length;
        const stop = wordMarks[index + 1]?.index ?? content.length;
        const text = content.slice(begin, stop).replace(/<[^>]+>/g, "").trim();
        const startMs = parseTime(mark[1]);
        if (text && startMs !== undefined) {
          const endMs = wordMarks[index + 1] ? parseTime(wordMarks[index + 1][1]) ?? startMs : startMs;
          words.push({ text, startMs, endMs });
        }
      });
    }
    for (const startMs of lineTimes.length ? lineTimes : [words[0]?.startMs ?? 0]) {
      const text = words.length ? words.map((word) => word.text).join(" ") : content.replace(/<[^>]+>/g, "").trim();
      if (text) lines.push({ text, startMs, endMs: startMs, words });
    }
  }
  return toLines(lines);
}

function parseQrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const row of raw.split(/\r?\n/)) {
    const marks = [...row.matchAll(/\{(\d+),(\d+)\}/g)];
    if (!marks.length) continue;
    const words: LyricWord[] = [];
    marks.forEach((mark, index) => {
      const begin = (mark.index ?? 0) + mark[0].length;
      const stop = marks[index + 1]?.index ?? row.length;
      const text = row.slice(begin, stop).replace(/\{\d+,\d+\}/g, "").trim();
      if (!text) return;
      const startMs = Number(mark[1]);
      const durationMs = Number(mark[2]);
      words.push({ text, startMs, endMs: startMs + durationMs });
    });
    if (words.length) {
      const startMs = words[0].startMs;
      lines.push({ text: words.map((word) => word.text).join(" "), startMs, endMs: words.at(-1)?.endMs ?? startMs, words });
    }
  }
  return toLines(lines);
}

function parseTtml(raw: string): LyricLine[] {
  if (typeof DOMParser === "undefined") return [];
  const document = new DOMParser().parseFromString(raw, "application/xml");
  if (document.querySelector("parsererror")) return [];
  const paragraphs = [...document.getElementsByTagNameNS("*", "p")];
  const lines: LyricLine[] = [];
  for (const paragraph of paragraphs) {
    const startMs = parseTime(paragraph.getAttribute("begin")) ?? 0;
    const endMs = parseTime(paragraph.getAttribute("end")) ?? startMs;
    const spans = [...paragraph.getElementsByTagNameNS("*", "span")]
      .map((span) => ({
        text: span.textContent?.trim() ?? "",
        startMs: parseTime(span.getAttribute("begin")) ?? startMs,
        endMs: parseTime(span.getAttribute("end")) ?? 0,
      }))
      .filter((word) => word.text && (word.startMs !== startMs || word.endMs > startMs));
    const text = paragraph.textContent?.replace(/\s+/g, " ").trim() ?? "";
    if (text) lines.push({ text, startMs, endMs, words: spans });
  }
  return toLines(lines);
}

function parseLyricsPlus(raw: string): LyricLine[] {
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(payload)) return [];
  const lines = payload.flatMap((entry): LyricLine[] => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Record<string, unknown>;
    const text = typeof row.text === "string" ? row.text : "";
    const startMs = typeof row.time === "number" ? row.time : Number(row.time);
    const durationMs = typeof row.duration === "number" ? row.duration : Number(row.duration);
    if (!text.trim() || !Number.isFinite(startMs)) return [];
    const syllabus = Array.isArray(row.syllabus) ? row.syllabus : [];
    const words = syllabus.flatMap((word): LyricWord[] => {
      if (!word || typeof word !== "object") return [];
      const token = word as Record<string, unknown>;
      const tokenText = typeof token.text === "string" ? token.text : "";
      const tokenStart = typeof token.time === "number" ? token.time : Number(token.time);
      const tokenDuration = typeof token.duration === "number" ? token.duration : Number(token.duration);
      return tokenText && Number.isFinite(tokenStart)
        ? [{ text: tokenText, startMs: tokenStart, endMs: tokenStart + (Number.isFinite(tokenDuration) ? tokenDuration : 0) }]
        : [];
    });
    return [{ text, startMs, endMs: startMs + (Number.isFinite(durationMs) ? durationMs : 0), words }];
  });
  return toLines(lines);
}

export function parseLyrics(result: LyricsProviderResult): LyricLine[] {
  if (result.format === "lyricsplus-v2") return parseLyricsPlus(result.lyrics);
  if (result.format === "ttml") return parseTtml(result.lyrics);
  if (result.format === "qrc") return parseQrc(result.lyrics);
  if (result.format === "lrc") return parseLrc(result.lyrics);
  return toLines(result.lyrics.split(/\r?\n/).map((text) => ({ text, startMs: 0, endMs: 0, words: [] })));
}

function stripFeatureSegment(value: string): string {
  return value.split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i, 1)[0].trim();
}

function coreTitle(value: string): string {
  let title = stripFeatureSegment(value).trim();
  title = title.replace(/\s*\((?:19|20)\d{2}\)\s*$/, "");
  title = title.replace(/\s*\((?:remaster(?:ed)?|live|radio edit|mono|stereo|edit)(?:\s+[^)]*)?\)\s*$/i, "");
  title = title.replace(/\s+-\s+(?:remaster(?:ed)?|live|radio edit|mono|stereo|edit|single version|album version)(?:\s+\d{4})?\s*$/i, "");
  return normalize(title);
}

function firstArtist(value: string): string {
  return normalize(stripFeatureSegment(value).split(",", 1)[0]);
}

function matchesTrack(result: LyricsProviderResult, track: Track): boolean {
  if (!result.title || !result.artist) return false;
  if (coreTitle(result.title) !== coreTitle(track.title) || firstArtist(result.artist) !== firstArtist(track.artist)) return false;
  if (track.isrc && result.isrc && track.isrc.toUpperCase() !== result.isrc.toUpperCase()) return false;
  return true;
}

export async function fetchLyrics(track: Track, signal?: AbortSignal): Promise<LyricsResult | null> {
  let plainFallback: LyricsResult | null = null;
  for (const provider of LYRICS_PROVIDER_ORDER) {
    if (signal?.aborted) return plainFallback;
    try {
      const result = await fetchLyricsProvider(provider, track);
      if (!result || !matchesTrack(result, track)) continue;
      const lines = parseLyrics(result);
      if (!lines.length) continue;
      const matched = { ...result, lines };
      if (result.format !== "plain") return matched;
      plainFallback ??= matched;
    } catch {
      // Errors and timeouts are expected for public fallbacks. Keep the order.
    }
  }
  return plainFallback;
}
