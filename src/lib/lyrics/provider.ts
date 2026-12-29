import { fetchLyricsProvider, type LyricsProvider, type LyricsProviderResult } from "../native";
import { readLyrics } from "../local/client";
import type { LyricsCandidate } from "./sources";
import type { Track } from "../playback";

export type LyricWord = { text: string; startMs: number; endMs: number };
export type LyricLine = { text: string; startMs: number; endMs: number; words: LyricWord[] };
export type LyricsResult = LyricsProviderResult & {
  lines: LyricLine[];
  /** Which of the walk's sources answered. Absent on a result that came from somewhere else. */
  provider?: LyricsProvider;
};

export const LYRICS_PROVIDER_ORDER: readonly LyricsProvider[] = [
  // lrc.red first: it answers with word timing, so the panel can light the word being sung rather
  // than the whole line. LRCLIB stays behind it as the fallback he asked for.
  "lrc.red",
  "LRCLIB",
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
  .replace(/\s+/g, " ")
  // "?" and "!!!" are real names, so they must not all reduce to nothing.
  || value.trim().toLocaleLowerCase();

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

/**
 * A line that is nothing but a parenthesised aside, which is a stage direction and not a lyric.
 *
 * Sources carry these as timed lines: lrc.red has "(صوت)" stamped at 00:33 in a real sheet, and
 * drawing it as a lyric is faithful to the file and wrong for a listener. The rule is deliberately
 * narrow: the whole line has to be one parenthesised group holding a single word, so "(صوت)",
 * "(Laughter)" and "(Applause)" go, while a backing vocal - "(oh oh)" - and a lyric that opens with
 * a bracket - "(I can't get no) satisfaction" - stay. A line with words outside the bracket always
 * stays.
 */
const STAGE_DIRECTION = /^\([^()]{1,40}\)$/u;
const isStageDirection = (text: string): boolean => {
  const trimmed = text.trim();
  return STAGE_DIRECTION.test(trimmed) && trimmed.split(/\s+/).length === 1;
};

const toLines = (lines: LyricLine[]): LyricLine[] => {
  const sorted = lines
    .filter((line) => line.text.trim() && !isStageDirection(line.text))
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

// These rules mirror strip_title and artist_matches in src-tauri/src/lyrics.rs.
function stripFeatureSegment(value: string): string {
  return value.split(/\s+(?:feat\.|feat\s|ft\.|ft\s|featuring\s)/i, 1)[0].trim();
}

const isYear = (word: string): boolean => /^(?:19|20)\d{2}$/.test(word);
const isFeatureCredit = (value: string): boolean => /^\s*(?:feat\.|feat |ft\.|ft |featuring )/i.test(value);

function isVersionSuffix(value: string): boolean {
  const words = normalize(value).split(" ");
  if (isYear(words[0])) words.shift();
  if (words[0] === "digital" || words[0] === "digitally") words.shift();
  const tail = (rest: string[]) => rest.length === 0
    || (rest.length === 1 && (isYear(rest[0]) || rest[0] === "version" || rest[0] === "mix"));
  const [first, second] = words;
  if (first === "remaster" || first === "remastered") return true;
  if (first === "live" && ["at", "from", "in"].includes(second)) return true;
  if (["live", "mono", "stereo", "edit"].includes(first)) return tail(words.slice(1));
  if (first === "radio" && second === "edit") return tail(words.slice(2));
  return words.length === 2 && (first === "single" || first === "album") && second === "version";
}

function coreTitle(value: string): string {
  let title = value.trim()
    .replace(/(?<=.)(?:\((?:feat\.|feat |ft\.|ft |featuring )[^)]*\)|\[(?:feat\.|feat |ft\.|ft |featuring )[^\]]*\])/i, "")
    .trim()
    .replace(/ {2}/g, " ");
  for (;;) {
    const bracket = title.match(/(?:\(([^(]*)\)|\[([^[]*)\])$/);
    const dash = bracket ? -1 : title.lastIndexOf(" - ");
    const inside = bracket ? (bracket[1] ?? bracket[2]).trim() : title.slice(dash + 3);
    const start = bracket?.index ?? dash;
    const removable = start > 0
      && (isVersionSuffix(inside) || isFeatureCredit(inside) || (Boolean(bracket) && isYear(inside)));
    if (!removable) break;
    title = title.slice(0, start).trimEnd();
  }
  const credit = title.search(/ (?:feat\.|featuring) /i);
  if (credit >= 0 && !/\(|\[| - /.test(title.slice(credit))) title = title.slice(0, credit);
  return normalize(title);
}

function artistMatches(found: string, track: Track): boolean {
  const credits = stripFeatureSegment(found);
  const primary = track.primaryArtist?.trim();
  if (!primary) {
    const first = (value: string) => normalize(stripFeatureSegment(value).split(",", 1)[0]);
    return first(found) === first(track.artist);
  }
  const lower = credits.toLocaleLowerCase();
  const lead = primary.toLocaleLowerCase();
  return normalize(credits) === normalize(primary)
    || normalize(credits) === normalize(track.artist)
    || (lower.startsWith(lead) && lower.slice(lead.length).trimStart().startsWith(","));
}

/** The same tolerance the native matcher uses for a synced record's duration. */
export const LYRICS_DURATION_TOLERANCE_S = 15;

/**
 * Providers whose documents carry no title or artist of their own. Apple's TTML is one of
 * them, so those results are matched on the document's own duration instead: an independent
 * measurement of the audio rather than a restatement of the request. No duration, no match.
 */
const METADATA_LESS_PROVIDERS: readonly LyricsProvider[] = ["BetterLyrics", "BetterLyrics Portato"];

export function matchesTrack(result: LyricsProviderResult, track: Track, provider?: LyricsProvider): boolean {
  if (!result.title || !result.artist) {
    if (!provider || !METADATA_LESS_PROVIDERS.includes(provider)) return false;
    if (typeof result.durationSeconds !== "number" || !Number.isFinite(result.durationSeconds)) return false;
    if (!track.durationMs || track.durationMs <= 0) return false;
    return Math.abs(result.durationSeconds - track.durationMs / 1000) <= LYRICS_DURATION_TOLERANCE_S;
  }
  if (coreTitle(result.title) !== coreTitle(track.title) || !artistMatches(result.artist, track)) return false;
  if (track.isrc && result.isrc && track.isrc.toUpperCase() !== result.isrc.toUpperCase()) return false;
  return true;
}

/** The longest the whole walk may take, however many providers are slow. */
export const LYRICS_WALK_BUDGET_MS = 15_000;

const OUT_OF_TIME = Symbol("out of time");

/**
 * The native side cancels a request at its own per-provider timeout. This only
 * stops the walk waiting once the budget for all of them is spent.
 */
async function within<T>(work: Promise<T>, ms: number): Promise<T | typeof OUT_OF_TIME> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<typeof OUT_OF_TIME>((resolve) => {
    timer = setTimeout(() => resolve(OUT_OF_TIME), ms);
  });
  try {
    return await Promise.race([work, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

export type LyricsOutcome =
  | { state: "found"; result: LyricsResult }
  | { state: "none" }
  | { state: "failed" };

/** Arabic letters, including the presentation forms a TTML source may use. */
const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;

/**
 * True when the sheet is written in Arabic script. A single stray letter is not
 * enough: the lyrics have to be mostly Arabic, so a Latin sheet with one Arabic
 * word in a title does not win.
 */
export function isArabicScript(lines: LyricLine[]): boolean {
  let arabic = 0;
  let letters = 0;
  for (const line of lines) {
    for (const character of line.text) {
      if (!/\p{L}/u.test(character)) continue;
      letters += 1;
      if (ARABIC_LETTER.test(character)) arabic += 1;
    }
  }
  return letters > 0 && arabic / letters >= 0.5;
}

/**
 * Whether this track could have an Arabic sheet at all. The hunt costs a wait, so it
 * is spent only where the song itself looks Arabic: the title or the artist. A song
 * with an Arabic sheet and a Latin title misses the hunt, and that is the right trade
 * against making every English track wait for a sheet that does not exist.
 */
export function looksArabic(track: Track): boolean {
  return ARABIC_LETTER.test(track.title) || ARABIC_LETTER.test(track.artist);
}

/** How long the walk keeps looking for an Arabic sheet after a Latin one answered. */
export const LYRICS_ARABIC_HUNT_MS = 1_500;

/**
 * The walk, with the difference between "nothing was found" and "nothing could be asked"
 * kept. A failure is not an absence: the panel has to be able to say which one it is.
 */
/**
 * Ask every source, not just the first that answers.
 *
 * The walk stops at the first good sheet because that is what playing a song needs. A comparison
 * needs all of them, so this asks in the same order and keeps everything that matched the track.
 * It is only ever called when somebody asks for it: five requests per track is not something to
 * do behind a record that is already playing.
 */
export async function fetchLyricsCandidates(
  track: Track,
  signal?: AbortSignal,
): Promise<LyricsCandidate[]> {
  const found: LyricsCandidate[] = [];
  for (const provider of LYRICS_PROVIDER_ORDER) {
    if (signal?.aborted) break;
    try {
      const result = await fetchLyricsProvider(provider, track);
      if (!result || !matchesTrack(result, track, provider)) continue;
      const lines = parseLyrics(result);
      if (!lines.length) continue;
      found.push({ provider, result: { ...result, lines, provider }, lines });
    } catch {
      // A public fallback that does not answer is expected, and is not a reason to stop.
    }
  }
  return found;
}

/**
 * True when the sheet carries its own timing, which is what decides whether the panel follows the
 * song or prints the words as prose. A `.lrc` with no timestamps in it is a `.txt` with a
 * different extension, and it is treated as one.
 */
export function sidecarIsTimed(text: string): boolean {
  return /^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/m.test(text);
}

/** A sidecar as a lyrics result, in the shape every other source answers in. */
export function sidecarResult(text: string, path: string): LyricsResult | null {
  const timed = sidecarIsTimed(text);
  const result: LyricsProviderResult = {
    source: "This file",
    sourceHref: path,
    format: timed ? "lrc" : "plain",
    lyrics: text,
  };
  const lines = parseLyrics(result);
  if (!lines.length) return null;
  return { ...result, lines };
}

/**
 * The words sitting beside the file, when the track is one of this computer's.
 *
 * This is the one lyrics source with nothing to match: the file is named after the song and sits
 * next to it, so it is that song's words by construction. A track with no sidecar falls through
 * to the ordinary walk, which is what a streaming track gets.
 */
async function sidecarLyrics(track: Track): Promise<LyricsResult | null> {
  if (!track.lyricsPath) return null;
  const text = await readLyrics(track.lyricsPath);
  if (!text || !text.trim()) return null;
  return sidecarResult(text, track.lyricsPath);
}

export async function fetchLyricsOutcome(
  track: Track,
  signal?: AbortSignal,
  preferred?: LyricsProvider | null,
): Promise<LyricsOutcome> {
  // A file beside the song answers before anything is asked over the network.
  try {
    const sidecar = await sidecarLyrics(track);
    if (sidecar) return { state: "found", result: sidecar };
  } catch {
    // A sidecar that cannot be read is not a reason to leave the song wordless: the walk runs.
  }
  let timedFallback: LyricsResult | null = null;
  let plainFallback: LyricsResult | null = null;
  let plainArabic: LyricsResult | null = null;
  let answered = false;
  const deadline = performance.now() + LYRICS_WALK_BUDGET_MS;
  // A Latin track keeps the walk it had: first synced sheet wins, no waiting.
  const hunt = looksArabic(track);
  let huntDeadline = Infinity;
  // A source the person chose is asked first; the rest of the walk still runs behind it, because
  // a chosen source that has nothing for this track should not leave the song wordless.
  const order: readonly LyricsProvider[] = preferred
    ? [preferred, ...LYRICS_PROVIDER_ORDER.filter((provider) => provider !== preferred)]
    : LYRICS_PROVIDER_ORDER;
  for (const provider of order) {
    if (signal?.aborted) break;
    const remaining = Math.min(deadline, huntDeadline) - performance.now();
    // Keep already matched plain lyrics when the walk has no budget left.
    if (remaining <= 0) break;
    try {
      const result = await within(fetchLyricsProvider(provider, track), remaining);
      if (result === OUT_OF_TIME) break;
      answered = true;
      if (!result || !matchesTrack(result, track, provider)) continue;
      const lines = parseLyrics(result);
      if (!lines.length) continue;
      const matched = { ...result, lines, provider };
      const arabic = isArabicScript(lines);
      if (result.format !== "plain") {
        if (arabic || !hunt) return { state: "found", result: matched };
        // Only an Arabic-looking song holds a Latin sheet back, and only briefly, so a
        // synced Arabic one from a later source can still win.
        if (!timedFallback) {
          timedFallback = matched;
          huntDeadline = performance.now() + LYRICS_ARABIC_HUNT_MS;
        }
        continue;
      }
      if (arabic) plainArabic ??= matched;
      else plainFallback ??= matched;
    } catch {
      // Errors and timeouts are expected for public fallbacks. Keep the order.
    }
  }
  if (timedFallback) return { state: "found", result: timedFallback };
  if (plainArabic) return { state: "found", result: plainArabic };
  if (plainFallback) return { state: "found", result: plainFallback };
  return { state: answered ? "none" : "failed" };
}

export async function fetchLyrics(track: Track, signal?: AbortSignal): Promise<LyricsResult | null> {
  const outcome = await fetchLyricsOutcome(track, signal);
  return outcome.state === "found" ? outcome.result : null;
}
