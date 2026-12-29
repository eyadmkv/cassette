import type { LyricsProvider } from "../native";
import type { Track } from "../playback";
import type { LyricLine, LyricsResult } from "./provider";

/**
 * Which source the words come from, and which source is actually better.
 *
 * Two separate jobs. The choice is the person's: automatic, or one named source that they would
 * rather have even if the walk would have found another first. The judgement is the app's, and it
 * is made per track from things that can be checked rather than from a list of names: whether the
 * sheet is timed, whether its length matches the recording that is playing, whether it names the
 * same ISRC, and whether it keeps words timed to the syllable. A source that is good for one
 * record is not automatically good for the next one.
 */

export type LyricsSourceChoice = "auto" | LyricsProvider;

const STORAGE_KEY = "cassette.lyricsSource";

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readLyricsSourceChoice(
  providers: readonly LyricsProvider[],
  storage = safeStorage(),
): LyricsSourceChoice {
  if (!storage) return "auto";
  try {
    const saved = storage.getItem(STORAGE_KEY);
    // A source that has since been dropped from the walk reads as automatic rather than as a
    // choice the app cannot honour.
    return saved && (providers as readonly string[]).includes(saved)
      ? (saved as LyricsProvider)
      : "auto";
  } catch {
    return "auto";
  }
}

export function writeLyricsSourceChoice(
  choice: LyricsSourceChoice,
  storage = safeStorage(),
): void {
  try {
    if (choice === "auto") storage?.removeItem(STORAGE_KEY);
    else storage?.setItem(STORAGE_KEY, choice);
  } catch {
    // A browser that refuses storage keeps the choice for this session only.
  }
}

/** One source's answer for one track. */
export type LyricsCandidate = {
  provider: LyricsProvider;
  result: LyricsResult;
  lines: LyricLine[];
};

/** What is true about a candidate, and how much those facts are worth. */
export type LyricsJudgement = {
  provider: LyricsProvider;
  source: string;
  timed: boolean;
  wordTimed: boolean;
  /** How much longer or shorter the sheet says the record is, in ms. Null when it says nothing. */
  durationDeltaMs: number | null;
  isrcMatch: boolean;
  /** Where the last line starts, as a share of the track's own length. */
  coverage: number;
  score: number;
  /** One sentence a person can read, saying why this scored the way it did. */
  reason: string;
};

export const CLOSE_ENOUGH_MS = 3_000;
export const DIFFERENT_VERSION_MS = 10_000;

function formatDelta(deltaMs: number): string {
  const seconds = Math.round(Math.abs(deltaMs) / 1000);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/**
 * Judge one candidate against the track that is playing.
 *
 * The weights are deliberately coarse. This is a recommendation with a reason attached, not a
 * number anybody is meant to tune: what matters is that a timed sheet beats an untimed one, that
 * a sheet whose length matches the recording beats one that describes a different version, and
 * that a silent fallback shows up as a worse score rather than as nothing.
 */
export function judgeCandidate(track: Track, candidate: LyricsCandidate): LyricsJudgement {
  const lines = candidate.lines;
  const timed = lines.some((line) => line.startMs > 0);
  const wordTimed = lines.some((line) => line.words.length > 1);
  const reported = candidate.result.durationSeconds;
  const durationDeltaMs = typeof reported === "number" && reported > 0
    ? Math.round(reported * 1000 - track.durationMs)
    : null;
  const isrcMatch = Boolean(
    track.isrc && candidate.result.isrc && track.isrc === candidate.result.isrc,
  );
  const lastStart = lines.reduce((latest, line) => Math.max(latest, line.startMs), 0);
  const coverage = track.durationMs > 0 ? Math.min(lastStart / track.durationMs, 1) : 0;

  let score = 0;
  const notes: string[] = [];

  if (timed) {
    score += 20;
    notes.push(wordTimed ? "timed to the word" : "timed");
  } else {
    notes.push("words only, no timing");
  }
  if (wordTimed) score += 8;

  if (isrcMatch) {
    score += 40;
    notes.push("its ISRC is the one this track plays");
  }

  if (durationDeltaMs !== null) {
    if (Math.abs(durationDeltaMs) <= CLOSE_ENOUGH_MS) {
      score += 20;
      notes.push("its length matches this recording");
    } else if (Math.abs(durationDeltaMs) <= DIFFERENT_VERSION_MS) {
      score += 5;
      notes.push(`it runs ${formatDelta(durationDeltaMs)} ${durationDeltaMs > 0 ? "longer" : "shorter"} than this recording`);
    } else {
      score -= 15;
      notes.push(`it runs ${formatDelta(durationDeltaMs)} ${durationDeltaMs > 0 ? "longer" : "shorter"} than this recording, so it is another version`);
    }
  }

  if (coverage >= 0.6) {
    score += 10;
  } else if (timed) {
    score -= 5;
    notes.push("its last line comes well before the song ends");
  }
  if (lines.length >= 8) score += 2;

  return {
    provider: candidate.provider,
    source: candidate.result.source,
    timed,
    wordTimed,
    durationDeltaMs,
    isrcMatch,
    coverage,
    score,
    reason: notes.join(", "),
  };
}

export type LyricsRecommendation = {
  ranked: LyricsJudgement[];
  /** The one to use, or null when nothing answered. */
  best: LyricsJudgement | null;
  /** A sentence for the panel: which source and why, or that they are equivalent. */
  summary: string;
};

/** Rank what answered, and say in one line which to use and why. */
export function recommendSource(track: Track, candidates: LyricsCandidate[]): LyricsRecommendation {
  const ranked = candidates
    .map((candidate) => judgeCandidate(track, candidate))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0] ?? null;
  if (!best) {
    return { ranked, best: null, summary: "No source answered for this track." };
  }
  const runnerUp = ranked[1];
  if (!runnerUp || runnerUp.score < best.score) {
    // The headline is the answer, and the reasons live in the list under it. Saying the reason
    // twice, once in the sentence and once in the row, reads as a stutter.
    return { ranked, best, summary: `${best.source} has the better sheet for this track.` };
  }
  // A tie is worth saying out loud: two sources that are equally good for this track means the
  // choice is about which name they would rather see, not about which sheet is better.
  return {
    ranked,
    best,
    summary: `${best.source} and ${runnerUp.source} are equally good here.`,
  };
}
