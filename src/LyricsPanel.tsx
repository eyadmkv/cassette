import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Track } from "./lib/playback";
import { fetchLyrics, type LyricsResult } from "./lib/lyrics/provider";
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

type Props = {
  track: Track | null;
  /** Where the song is and when that was measured, so the panel can run its own clock. */
  anchor: LyricAnchor | null;
  playing: boolean;
  onSeek: (positionMs: number) => void;
};

export function LyricsPanel({ track, anchor, playing, onSeek }: Props) {
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [following, setFollowing] = useState(true);
  const [activeIndex, setActiveIndex] = useState(-1);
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
  const requestTrack = useMemo(() => trackId && trackTitle && trackArtist ? {
    id: trackId,
    title: trackTitle,
    artist: trackArtist,
    primaryArtist: trackPrimaryArtist,
    album: trackAlbum ?? "",
    durationMs: trackDurationMs ?? 0,
    isrc: trackIsrc,
  } : null, [trackId, trackTitle, trackArtist, trackPrimaryArtist, trackAlbum, trackDurationMs, trackIsrc]);

  useEffect(() => {
    setResult(null);
    setFollowing(true);
    setActiveIndex(-1);
    activeRef.current = -1;
    scrolledTo.current = -1;
    broughtIntoView.current = false;
    if (!requestTrack || requestTrack.durationMs <= 0) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void fetchLyrics(requestTrack, controller.signal)
      .then((lyrics) => {
        if (!controller.signal.aborted) setResult(lyrics);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [requestTrack]);

  useEffect(() => {
    anchorRef.current = anchor;
  }, [anchor]);

  useEffect(() => {
    followingRef.current = following;
  }, [following]);

  const starts = useMemo(() => result?.lines.map((line) => line.startMs) ?? [], [result]);
  const timed = starts.some((start) => start > 0);
  const durationMs = trackDurationMs && trackDurationMs > 0 ? trackDurationMs : 0;

  const livePosition = useCallback(() => {
    const current = anchorRef.current;
    if (!current) return 0;
    return positionAt(current, Date.now(), durationMs);
  }, [durationMs]);

  /** Word fill is a CSS animation per word: the browser runs it, this only starts it. */
  const startWords = useCallback((index: number, positionMs: number) => {
    const line = result?.lines[index];
    const element = lineElements.current.get(index);
    if (!line || !element) return;
    const words = element.querySelectorAll<HTMLElement>(".lyrics-word");
    words.forEach((word, wordIndex) => {
      const timing = line.words[wordIndex];
      if (!timing) return;
      if (wordProgress(timing, positionMs) >= 1) {
        word.classList.remove("is-current");
        word.classList.add("is-sung");
        word.style.removeProperty("--word-duration");
        word.style.removeProperty("--word-delay");
        return;
      }
      word.classList.add("is-current");
      word.style.setProperty("--word-duration", `${Math.max(1, timing.endMs - timing.startMs)}ms`);
      word.style.setProperty("--word-delay", `${timing.startMs - positionMs}ms`);
    });
  }, [result]);

  const scrollToLine = useCallback((index: number, instant: boolean) => {
    const container = viewport.current;
    const line = lineElements.current.get(index);
    if (!container || !line) return;
    const top = container.scrollTop + line.getBoundingClientRect().top - container.getBoundingClientRect().top;
    const target = Math.max(0, top + line.offsetHeight / 2 - container.clientHeight / 2);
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
    const target = followIndex(starts, positionMs);
    if (followingRef.current && target >= 0 && target !== scrolledTo.current) {
      scrolledTo.current = target;
      scrollToLine(target, instant);
    }
  }, [scrollToLine, starts, timed]);

  // One loop for the whole panel: it moves the highlight and the scroll, and re-renders
  // React only when the line changes, never once per frame.
  useEffect(() => {
    if (!timed || !result) return;
    if (!playing) {
      sync(livePosition(), true);
      return;
    }
    let frame = 0;
    const step = () => {
      const positionMs = livePosition();
      const seeked = isSeek(lastPosition.current, positionMs);
      lastPosition.current = positionMs;
      if (seeked) {
        scrolledTo.current = -1;
        startWords(activeLineIndex(starts, positionMs), positionMs);
      }
      sync(positionMs, seeked);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [livePosition, playing, result, startWords, starts, sync, timed]);

  // A new line starts its words on the live clock, so a word that is already half sung
  // picks up part way through instead of starting from the beginning.
  useEffect(() => {
    if (activeIndex < 0) return;
    startWords(activeIndex, livePosition());
  }, [activeIndex, livePosition, startWords]);

  // The panel sits below the deck, so on a short window it opens out of sight. Bring it
  // into view once, without taking focus from whatever the person is doing.
  useEffect(() => {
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
  }, [result]);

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

  if (!track) return null;

  const followNow = () => {
    resumeFollowing();
    const positionMs = livePosition();
    const index = activeLineIndex(starts, positionMs);
    scrolledTo.current = index;
    scrollToLine(index, false);
  };

  return (
    <section className="lyrics-panel" aria-label="Lyrics" ref={panel}>
      <div className="lyrics-heading">
        <h2>Lyrics</h2>
        {result?.lines.length && !following ? <button className="text lyrics-follow" onClick={followNow}>Follow</button> : null}
      </div>
      {loading ? <p className="lyrics-status" role="status">Looking for lyrics…</p> : null}
      {!loading && !result ? <p className="lyrics-status" role="status">No lyrics were found for this track.</p> : null}
      {result ? (
        <>
          <div
            className="lyrics-viewport"
            ref={viewport}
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
              return (
                <p
                  key={`${line.startMs}-${index}`}
                  className={`lyrics-line${active ? " is-active" : ""}`}
                  ref={(element) => {
                    if (element) lineElements.current.set(index, element);
                    else lineElements.current.delete(index);
                  }}
                  onClick={() => { if (line.startMs > 0) onSeek(line.startMs); }}
                >
                  {line.words.length
                    ? line.words.map((word, wordIndex) => (
                      <span key={`${word.startMs}-${wordIndex}`} className="lyrics-word">{word.text}</span>
                    ))
                    : <span className="lyrics-word">{line.text}</span>}
                </p>
              );
            })}
            <div className="lyrics-spacer" aria-hidden="true" />
          </div>
          <footer className="lyrics-credit">
            <span>Lyrics by <a href={result.sourceHref} target="_blank" rel="noreferrer">{result.source}</a></span>
            {result.source === "Unison" && result.submitterName && result.submitterHref ? (
              <span>Submitted by <a href={result.submitterHref} target="_blank" rel="noreferrer">{result.submitterName}</a></span>
            ) : null}
          </footer>
        </>
      ) : null}
    </section>
  );
}
