import { useEffect, useMemo, useRef, useState } from "react";
import type { Track } from "./lib/playback";
import { fetchLyrics, type LyricsResult } from "./lib/lyrics/provider";
import "./lyrics.css";

type Props = {
  track: Track | null;
  positionMs: number;
  onSeek: (positionMs: number) => void;
};

export function LyricsPanel({ track, positionMs, onSeek }: Props) {
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [following, setFollowing] = useState(true);
  const viewport = useRef<HTMLDivElement>(null);
  const activeLine = useRef<HTMLParagraphElement>(null);
  const programmaticScrollTop = useRef<number | null>(null);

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

  const lineIndex = useMemo(() => {
    if (!result?.lines.length || result.lines.every((line) => line.startMs === 0)) return -1;
    let found = -1;
    result.lines.forEach((line, index) => {
      if (line.startMs <= positionMs) found = index;
    });
    return found;
  }, [positionMs, result]);

  useEffect(() => {
    if (!following || !viewport.current || !activeLine.current) return;
    const container = viewport.current;
    const line = activeLine.current;
    const target = container.scrollTop + line.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientHeight * 0.2;
    const scrollTop = Math.max(0, target);
    programmaticScrollTop.current = scrollTop;
    container.scrollTop = scrollTop;
  }, [following, lineIndex]);

  if (!track) return null;

  const markManualScroll = () => setFollowing(false);
  const followNow = () => setFollowing(true);

  return (
    <section className="lyrics-panel" aria-label="Lyrics">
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
              const expected = programmaticScrollTop.current;
              const actual = viewport.current?.scrollTop;
              programmaticScrollTop.current = null;
              if (expected !== null && actual !== undefined && Math.abs(actual - expected) < 1) return;
              setFollowing(false);
            }}
          >
            <div className="lyrics-spacer" aria-hidden="true" />
            {result.lines.map((line, index) => {
              const active = index === lineIndex;
              const hasWords = line.words.length > 0;
              return (
                <p
                  key={`${line.startMs}-${index}`}
                  className={`lyrics-line${active ? " is-active" : ""}`}
                  ref={active ? activeLine : undefined}
                  onClick={() => { if (line.startMs > 0) onSeek(line.startMs); }}
                >
                  {hasWords ? line.words.map((word, wordIndex) => {
                    const sung = positionMs >= word.endMs;
                    const current = positionMs >= word.startMs && positionMs < word.endMs;
                    const fraction = current && word.endMs > word.startMs
                      ? Math.max(0, Math.min(1, (positionMs - word.startMs) / (word.endMs - word.startMs)))
                      : sung ? 1 : 0;
                    return (
                      <span
                        key={`${word.startMs}-${wordIndex}`}
                        className={`lyrics-word${sung ? " is-sung" : ""}${current ? " is-current" : ""}`}
                        style={{ "--word-progress": `${fraction * 100}%` } as React.CSSProperties}
                      >{word.text}</span>
                    );
                  }) : <span className={active ? "lyrics-word is-current" : "lyrics-word"}>{line.text}</span>}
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
