import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Track } from "./lib/playback";
import { formatTime } from "./lib/format";
import {
  fetchLyricsCandidates,
  fetchLyricsOutcome,
  LYRICS_PROVIDER_ORDER,
  type LyricLine,
  type LyricsResult,
} from "./lib/lyrics/provider";
import {
  readLyricsSourceChoice,
  recommendSource,
  writeLyricsSourceChoice,
  type LyricsRecommendation,
  type LyricsSourceChoice,
} from "./lib/lyrics/sources";
import { LyricsSourcePicker } from "./LyricsSourcePicker";
import { lineDirection } from "./lib/lyrics/direction";
import { LyricsVerdict } from "./LyricsVerdict";
import { watchWindowVisibility, windowIsHidden } from "./lib/window-visibility";
import {
  activeLineIndex,
  followIndex,
  isSeek,
  positionAt,
  wordProgress,
  type LyricAnchor,
} from "./lib/lyrics/clock";
import "./lyrics.css";

/** After a hand scroll the panel picks the song back up on its own. */
const MANUAL_RESUME_MS = 5_000;
/** How long our own smooth scroll is allowed to produce scroll events. */
const SCROLL_SETTLE_MS = 700;

/**
 * A line's words, each in its own span, with the separator the script needs between them.
 *
 * A right-to-left line separates its words with a real space rather than the stylesheet's margin.
 * The margin is measured between advance boxes, and Arabic final forms do not agree with theirs -
 * measured on the 00:24 line of a real sheet, the same rule produced ink gaps from 7 to 11 pixels
 * on one line. A space is measured by the shaper, from the glyphs it just laid out. The space is
 * its own text node, outside both spans: inside one it would become part of the emphasised word
 * and change the width of the line as the highlight moves.
 */
function wordNodes(line: LyricLine, rtl: boolean): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  line.words.forEach((word, index) => {
    if (index > 0 && rtl) nodes.push(" ");
    nodes.push(<span key={`${word.startMs}-${index}`} className="lyrics-word">{word.text}</span>);
  });
  return nodes;
}

type Props = {
  track: Track | null;
  /** Where the song is and when that was measured, so the panel can run its own clock. */
  anchor: LyricAnchor | null;
  playing: boolean;
  onSeek: (positionMs: number) => void;
  /** The sheet is opened from the transport, not always present. */
  open: boolean;
  /** The line being sung, for the label on the tape. Null when there is none. */
  onSungLine?: (line: { text: string; startMs: number } | null) => void;
  /** Whether the words on the sheet carry timing, so the tape's label can say which it is. */
  onTiming?: (state: "timed" | "plain" | null) => void;
};

/** What the sheet is showing, and the difference between nothing found and nothing asked. */
type Status = "idle" | "loading" | "found" | "none" | "failed";

/**
 * Where the line being sung sits on the paper, as a fraction of the scroller's height.
 *
 * Above the middle on purpose. Measured at 1440x790 the scroller is 487px, and this puts the sung
 * line's centre 178px below its top edge and 256px above its bottom: the line before it stays
 * whole above it instead of being sliced at the top edge, which is what centring produced.
 */
const SUNG_LINE_ANCHOR = 0.42;

/**
 * How far under the heading the sheet starts, in pixels, before anything is sung.
 *
 * The first line has nothing above it, so putting it on the anchor left a viewport's worth of
 * blank paper under the heading and read as a block pinned low. It goes just under the heading
 * instead, which is where the resting position and the start of a track both belong.
 */
const FIRST_LINE_GAP = 8;

export function LyricsPanel({ track, anchor, playing, onSeek, open, onSungLine, onTiming }: Props) {
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [attempt, setAttempt] = useState(0);
  const [following, setFollowing] = useState(true);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [focusLine, setFocusLine] = useState(-1);
  const [choice, setChoice] = useState<LyricsSourceChoice>(() => readLyricsSourceChoice(LYRICS_PROVIDER_ORDER));
  const [comparing, setComparing] = useState(false);
  const [recommendation, setRecommendation] = useState<LyricsRecommendation | null>(null);
  const panel = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const lineElements = useRef(new Map<number, HTMLParagraphElement>());
  const anchorRef = useRef<LyricAnchor | null>(anchor);
  const followingRef = useRef(true);
  const activeRef = useRef(-1);
  const scrolledTo = useRef(-1);
  const lastPosition = useRef(0);
  const programmaticUntil = useRef(0);
  const resumeTimer = useRef<number | null>(null);
  const broughtIntoView = useRef(false);

  const trackId = track?.id;
  const trackTitle = track?.title;
  const trackArtist = track?.artist;
  const trackPrimaryArtist = track?.primaryArtist;
  const trackAlbum = track?.album;
  const trackDurationMs = track?.durationMs;
  const trackIsrc = track?.isrc;
  // The words beside a local file are part of the request: without this the panel asks the
  // providers about a song whose lyrics are sitting next to it on disk.
  const trackLyricsPath = track?.lyricsPath;
  const requestTrack = useMemo(() => trackId && trackTitle && trackArtist ? {
    id: trackId,
    title: trackTitle,
    artist: trackArtist,
    primaryArtist: trackPrimaryArtist,
    album: trackAlbum ?? "",
    durationMs: trackDurationMs ?? 0,
    isrc: trackIsrc,
    ...(trackLyricsPath ? { lyricsPath: trackLyricsPath } : {}),
  } : null, [trackId, trackTitle, trackArtist, trackPrimaryArtist, trackAlbum, trackDurationMs, trackIsrc, trackLyricsPath]);

  useEffect(() => {
    setResult(null);
    setFollowing(true);
    setActiveIndex(-1);
    activeRef.current = -1;
    scrolledTo.current = -1;
    broughtIntoView.current = false;
    if (!requestTrack) {
      setStatus("none");
      return;
    }
    // A track with no known duration is still looked up: claiming a search that never
    // happened is worse than a miss.
    const controller = new AbortController();
    setStatus("loading");
    void fetchLyricsOutcome(requestTrack, controller.signal, choice === "auto" ? null : choice)
      .then((outcome) => {
        if (controller.signal.aborted) return;
        if (outcome.state === "found") {
          setResult(outcome.result);
          setStatus("found");
          return;
        }
        setResult(null);
        setStatus(outcome.state);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult(null);
          setStatus("failed");
        }
      });
    return () => controller.abort();
  }, [requestTrack, attempt, choice]);

  useEffect(() => {
    anchorRef.current = anchor;
  }, [anchor]);

  useEffect(() => {
    followingRef.current = following;
  }, [following]);

  const starts = useMemo(() => result?.lines.map((line) => line.startMs) ?? [], [result]);
  const timed = starts.some((start) => start > 0);
  // Words without timing are a real answer, not a failure, and they have to say so: a sheet
  // that silently never follows looks exactly like a bug, which is how it gets reported.
  const plainOnly = Boolean(result) && !timed;
  /**
   * Whether the words themselves carry timing, which is what the emphasis needs.
   *
   * A sheet can be timed by line and not by word - a plain LRC with a stamp on every line and no
   * marks inside them - and that is a different thing from a timed sheet. It used to be counted as
   * timed, so the panel said nothing, the words never lit one at a time, and the whole line lit at
   * its start: the emphasis looked stuck, and the sheet looked broken rather than limited. A gap
   * that is admitted is worth more than precision that is not there.
   */
  const wordTimed = useMemo(() => result?.lines.some((line) => line.words.length > 0) ?? false, [result]);
  const lineOnly = Boolean(result) && timed && !wordTimed;
  const durationMs = trackDurationMs && trackDurationMs > 0 ? trackDurationMs : 0;

  const livePosition = useCallback(() => {
    const current = anchorRef.current;
    if (!current) return 0;
    return positionAt(current, Date.now(), durationMs);
  }, [durationMs]);

  /**
   * The three weights inside the line being sung, applied to the words whose state changed.
   *
   * Called every frame while a song plays, not only when the line changes: the words of one line
   * have to take their turn as the clock reaches them, and a word that is set once at the start of
   * its line stays where it was put. That is what parked the emphasis on the first word of every
   * line. The class writes are guarded so a frame that changes nothing touches nothing.
   */
  const startWords = useCallback((index: number, positionMs: number) => {
    const line = result?.lines[index];
    const element = lineElements.current.get(index);
    if (!line || !element) return;
    const words = element.querySelectorAll<HTMLElement>(".lyrics-word");
    words.forEach((word, wordIndex) => {
      const timing = line.words[wordIndex];
      if (!timing) return;
      const sung = wordProgress(timing, positionMs) >= 1;
      const current = !sung && timing.startMs <= positionMs;
      if (sung) {
        if (!word.classList.contains("is-sung")) {
          word.classList.remove("is-current");
          word.classList.add("is-sung");
          word.style.removeProperty("--word-duration");
          word.style.removeProperty("--word-delay");
        }
        return;
      }
      if (!current) {
        // Not this word's turn yet: it waits with the words still to come rather than wearing the
        // emphasis early, which is what made a line read as one colour.
        if (word.classList.contains("is-current") || word.classList.contains("is-sung")) {
          word.classList.remove("is-current", "is-sung");
          word.style.removeProperty("--word-duration");
          word.style.removeProperty("--word-delay");
        }
        return;
      }
      if (!word.classList.contains("is-current")) {
        word.classList.remove("is-sung");
        word.classList.add("is-current");
        word.style.setProperty("--word-duration", `${Math.max(1, timing.endMs - timing.startMs)}ms`);
        word.style.setProperty("--word-delay", `${timing.startMs - positionMs}ms`);
      }
    });
  }, [result]);

  const scrollToLine = useCallback((index: number, instant: boolean) => {
    const container = viewport.current;
    const line = lineElements.current.get(index);
    if (!container || !line) return;
    const top = container.scrollTop + line.getBoundingClientRect().top - container.getBoundingClientRect().top;
    const wanted = index === 0
      ? top - FIRST_LINE_GAP
      : top + line.offsetHeight / 2 - container.clientHeight * SUNG_LINE_ANCHOR;
    const furthest = Math.max(0, container.scrollHeight - container.clientHeight);
    const target = Math.min(furthest, Math.max(0, wanted));
    programmaticUntil.current = Date.now() + SCROLL_SETTLE_MS;
    const still = instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({ top: target, behavior: still ? "auto" : "smooth" });
  }, []);

  /** Put the sung line in the middle, and move to the next one before it lights up. */
  const sync = useCallback((positionMs: number, instant: boolean) => {
    if (!timed) return;
    const index = activeLineIndex(starts, positionMs);
    if (index !== activeRef.current) {
      activeRef.current = index;
      setActiveIndex(index);
    }
    // The resting position is the first line. Before a song's first line there is no active line,
    // and leaving the sheet wherever the last track left it is what pinned a short sheet to the
    // bottom of the panel.
    const target = Math.max(0, followIndex(starts, positionMs));
    if (followingRef.current && target !== scrolledTo.current) {
      scrolledTo.current = target;
      scrollToLine(target, instant);
    }
  }, [scrollToLine, starts, timed]);

  // One loop for the whole panel: it moves the highlight and the scroll, and re-renders
  // React only when the line changes, never once per frame.
  useEffect(() => {
    if (!timed || !result) return;
    if (!playing) {
      const still = livePosition();
      startWords(activeLineIndex(starts, still), still);
      sync(still, true);
      return;
    }
    let frame = 0;
    const step = () => {
      // A hidden window draws nothing. The loop stops instead of running sixty frame callbacks a
      // second for a panel nobody can see, and the anchor carries the time it was away.
      if (windowIsHidden()) {
        frame = 0;
        return;
      }
      const positionMs = livePosition();
      const seeked = isSeek(lastPosition.current, positionMs);
      lastPosition.current = positionMs;
      if (seeked) scrolledTo.current = -1;
      // Every frame, not once per line: a word's turn comes between line changes.
      startWords(activeLineIndex(starts, positionMs), positionMs);
      sync(positionMs, seeked);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // Back from minimised: put the highlight where the song actually is, then carry on.
    const stopWatching = watchWindowVisibility((hidden) => {
      if (hidden || frame !== 0) return;
      sync(livePosition(), true);
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      stopWatching();
    };
  }, [livePosition, playing, result, startWords, starts, sync, timed]);

  // The tape's label prints the line being sung, so the panel hands it up. This is the callback
  // that was passed in and never called: `onSungLine` was declared on Props and nothing in this
  // file read it, so the label's line was always null and the tape printed nothing. Words
  // without timing have no line to name, and the label says so in its own way instead.
  useEffect(() => {
    if (!onSungLine) return;
    const line = timed ? result?.lines[activeIndex] : undefined;
    onSungLine(line ? { text: line.text, startMs: line.startMs } : null);
  }, [activeIndex, onSungLine, result, timed]);

  // A new line starts its words on the live clock, so a word that is already half sung
  // picks up part way through instead of starting from the beginning.
  useEffect(() => {
    if (activeIndex < 0) return;
    startWords(activeIndex, livePosition());
  }, [activeIndex, livePosition, startWords]);

  // The sheet can open out of sight on a short window. Bring it into view once, without
  // taking focus from whatever the person is doing, and never again while it stays open:
  // a new track's lyrics must not scroll the page out from under the tape.
  useEffect(() => {
    if (!open) {
      broughtIntoView.current = false;
      return;
    }
    if (!result?.lines.length || broughtIntoView.current) return;
    broughtIntoView.current = true;
    const element = panel.current;
    if (!element) return;
    const frame = requestAnimationFrame(() => {
      const rect = element.getBoundingClientRect();
      const visible = rect.top < window.innerHeight && rect.bottom > 0;
      if (!visible) element.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, result]);

  // New words, new sheet: the resting position is the first line, put there before anything
  // scrolls on its own. Without this the sheet keeps the scroll offset of the previous track,
  // and a short sheet lands at the bottom of the panel with its last line cut off.
  useEffect(() => {
    scrolledTo.current = -1;
    activeRef.current = -1;
    const container = viewport.current;
    if (container) container.scrollTop = 0;
    if (!result?.lines.length) return;
    const frame = requestAnimationFrame(() => scrollToLine(0, true));
    return () => cancelAnimationFrame(frame);
  }, [result, scrollToLine]);

  const resumeFollowing = useCallback(() => {
    if (resumeTimer.current !== null) {
      window.clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
    followingRef.current = true;
    setFollowing(true);
    scrolledTo.current = -1;
  }, []);

  const markManualScroll = useCallback(() => {
    followingRef.current = false;
    setFollowing(false);
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(resumeFollowing, MANUAL_RESUME_MS);
  }, [resumeFollowing]);

  useEffect(() => () => {
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
  }, []);

  // Paint the line as soon as the lyrics land, before the frame loop takes over, so the
  // label carries the sung line from the first paint rather than from the first frame.
  useEffect(() => {
    if (!result || !timed) return;
    sync(livePosition(), true);
  }, [livePosition, result, sync, timed]);

  useEffect(() => {
    onTiming?.(result ? (timed ? "timed" : "plain") : null);
  }, [onTiming, result, timed]);

  // Opening the sheet puts the sung line back in the middle without touching the follow itself.
  useEffect(() => {
    if (!open) return;
    scrolledTo.current = -1;
    const frame = requestAnimationFrame(() => sync(livePosition(), true));
    return () => cancelAnimationFrame(frame);
  }, [livePosition, open, sync]);

  const lineId = (index: number) => `lyrics-line-${index}`;
  const seekToLine = (index: number) => {
    const line = result?.lines[index];
    if (line) onSeek(line.startMs);
  };
  const onSheetKeyDown = (event: React.KeyboardEvent) => {
    if (!result?.lines.length) return;
    const last = result.lines.length - 1;
    const current = focusLine >= 0 ? focusLine : Math.max(activeIndex, 0);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(0, Math.min(last, current + (event.key === "ArrowDown" ? 1 : -1)));
      setFocusLine(next);
      lineElements.current.get(next)?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : last;
      setFocusLine(next);
      lineElements.current.get(next)?.scrollIntoView({ block: "nearest" });
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && focusLine >= 0) {
      event.preventDefault();
      seekToLine(focusLine);
    }
  };

  if (!track) return null;

  const followNow = () => {
    resumeFollowing();
    const positionMs = livePosition();
    const index = activeLineIndex(starts, positionMs);
    scrolledTo.current = index;
    scrollToLine(index, false);
  };

  return (
    <section className={`lyrics-panel${open ? " is-open" : ""}`} aria-label="Lyrics" ref={panel}>
      <div className="lyrics-heading">
        <h2>Lyrics</h2>
        {result?.lines.length && timed && !following ? <button className="text lyrics-follow" onClick={followNow}>Follow</button> : null}
      </div>

      {/* Which source the words come from, and which one is actually better for this record.
          The choice is kept between songs; the judgement is made again for every track, because
          a source that has the best sheet for one record may not have it for the next. */}
      <div className="lyrics-source">
        <span className="lyrics-source-label">Source</span>
        <LyricsSourcePicker
          choice={choice}
          providers={LYRICS_PROVIDER_ORDER}
          onChange={(next) => {
            setChoice(next);
            writeLyricsSourceChoice(next);
            setRecommendation(null);
          }}
        />
        <button
          className="lyrics-compare"
          disabled={!requestTrack || comparing}
          onClick={() => {
            if (!requestTrack) return;
            setComparing(true);
            void fetchLyricsCandidates(requestTrack)
              .then((candidates) => setRecommendation(recommendSource(requestTrack, candidates)))
              .catch(() => setRecommendation({ ranked: [], best: null, summary: "The sources did not answer." }))
              .finally(() => setComparing(false));
          }}
        >
          {comparing ? "Checking every source…" : "Which source is better?"}
        </button>
      </div>

      {recommendation ? <LyricsVerdict recommendation={recommendation} choice={choice} /> : null}

      {choice !== "auto" && result && result.provider && result.provider !== choice ? (
        <p className="lyrics-status">
          {choice} had nothing for this track, so these words come from {result.source}.
        </p>
      ) : null}
      {plainOnly ? (
        <p className="lyrics-status lyrics-plain" role="status">
          Words only: {result?.source} has no timing for this song, so the sheet will not follow along.
        </p>
      ) : null}
      {lineOnly ? (
        <p className="lyrics-status lyrics-plain" role="status">
          Lines only: {result?.source} has no word timing for this song, so the sheet follows by
          line and the words do not light one at a time.
        </p>
      ) : null}
      {status === "loading" ? <p className="lyrics-status" role="status">Looking for lyrics…</p> : null}
      {status === "none" ? <p className="lyrics-status" role="status">This track has no lyrics.</p> : null}
      {status === "failed" ? (
        <p className="lyrics-status" role="status">
          The lyrics lookup did not answer.{" "}
          <button className="text lyrics-retry" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </p>
      ) : null}
      {result ? (
        <>
          <div
            className="lyrics-viewport"
            ref={viewport}
            role="list"
            tabIndex={0}
            aria-label="Lyrics"
            aria-activedescendant={focusLine >= 0 ? lineId(focusLine) : undefined}
            onKeyDown={onSheetKeyDown}
            onWheel={markManualScroll}
            onTouchMove={markManualScroll}
            onPointerDown={(event) => { if (event.button === 0 && !(event.target as HTMLElement).closest(".lyrics-line")) markManualScroll(); }}
            onScroll={() => {
              // Our own smooth scroll emits scroll events; they are not the person scrolling.
              if (Date.now() < programmaticUntil.current) return;
              markManualScroll();
            }}
          >
            <div className="lyrics-spacer" aria-hidden="true" />
            {result.lines.map((line, index) => {
              const active = index === activeIndex;
              // One decision per line: the same one sets dir and chooses the word separator.
              const direction = lineDirection(line.text);
              return (
                <p
                  key={`${line.startMs}-${index}`}
                  id={lineId(index)}
                  role="listitem"
                  className={`lyrics-line${active ? " is-active" : ""}`}
                  // The direction comes from the whole line, not from its first strong
                  // character: a line that opens with a number or a Latin word is still Arabic,
                  // and dir="auto" would lay it out backwards. Alignment follows the same
                  // decision, because a line aligned one way and laid out the other is the worst
                  // version of this.
                  dir={direction ?? "auto"}
                  aria-current={active ? "true" : undefined}
                  aria-label={`${line.text}, ${formatTime(line.startMs)}`}
                  ref={(element) => {
                    if (element) lineElements.current.set(index, element);
                    else lineElements.current.delete(index);
                  }}
                  onClick={() => onSeek(line.startMs)}
                >
                  {line.words.length
                    ? wordNodes(line, direction === "rtl")
                    : <span className="lyrics-word">{line.text}</span>}
                </p>
              );
            })}
            <div className="lyrics-spacer" aria-hidden="true" />
            {/* Inside the scroller and after the last line, so it scrolls with the lyrics
                instead of pinning to the foot of the paper and eating the line above it. */}
            <footer className="lyrics-credit">
              <span>Lyrics by <a href={result.sourceHref} target="_blank" rel="noreferrer">{result.source}</a></span>
              {result.source === "Unison" && result.submitterName && result.submitterHref ? (
                <span>Submitted by <a href={result.submitterHref} target="_blank" rel="noreferrer">{result.submitterName}</a></span>
              ) : null}
            </footer>
          </div>
        </>
      ) : null}
    </section>
  );
}
