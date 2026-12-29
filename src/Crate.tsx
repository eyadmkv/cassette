import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Album } from "./lib/spotify/types";
import { cratePaletteArt, type Crate, type CrateItem } from "./lib/crate";
import { Artwork } from "./Artwork";
import {
  STRIP,
  clampFront,
  crateRun,
  frontLetter,
  railTarget,
  railState,
  runFor,
  sleeveFor,
  slotsFor,
} from "./lib/crate-layout";
import { SHELF_LETTERS, type LetterIndexState } from "./lib/shelf-index";
import type { Palette } from "./lib/palette";
import { RAIL_WIDTH } from "./lib/crate-layout";
import { sampleCoverPalette } from "./lib/spine-art";
import "./crate.css";

export type CrateProps = {
  crate: Crate;
  /** The height the deck leaves for the crate. Measured from the window when it is not given. */
  deckHeight?: number;
  letterIndexStatus?: LetterIndexState;
  /** A record was pulled out of the crate: the route changes, the crate keeps its place. */
  onPull?: (album: Album, index: number) => void;
  /** Where the run starts, so Back returns to the same front record. */
  initialFront?: number;
  /** The front record, when the page holds it, so a re-filing can keep the same record at the front. */
  front?: number;
  onFrontChange?: (index: number) => void;
  /** Filed by record count the rail has nothing to point at: it closes and stops taking presses. */
  railOff?: boolean;
  /** The list has not answered yet: the crate holds its shape with skeleton strips. */
  loading?: boolean;
  /** The list failed: the crate keeps its box and offers one retry. */
  failed?: boolean;
  onRetry?: () => void;
};

/**
 * The crate: records standing in a wooden box, spines out, one record at the front showing its
 * art. One axis only. The wheel, the drag and the arrow keys all flip it, and nothing else on the
 * page moves when they do.
 */
export function Crate({ crate, deckHeight, letterIndexStatus = "complete", onPull, initialFront = 0, front: controlledFront, onFrontChange, railOff = false, loading = false, failed = false, onRetry }: CrateProps) {
  const run = useMemo(() => crateRun(crate), [crate]);
  const art = useMemo(() => {
    const images = new Map<string, string | undefined>();
    let artist: string | null = null;
    for (const item of crate.items) {
      if (item.kind === "artist") artist = item.key;
      else if (item.kind === "letter") artist = null;
      else if (artist && !images.get(artist)) images.set(artist, item.album.image);
    }
    return images;
  }, [crate.items]);

  const [ownFront, setOwnFront] = useState(() => clampFront(run, initialFront));
  const front = clampFront(run, controlledFront ?? ownFront);
  // The wheel handler is mounted once per run, so it reads the front from a ref instead of a
  // stale closure: a wheel that flipped from an old index would jump the run backwards.
  const frontRef = useRef(front);
  frontRef.current = front;
  const onFrontChangeRef = useRef(onFrontChange);
  onFrontChangeRef.current = onFrontChange;
  // One printed colour per spine, taken from the record's own cover, so a spine is a strip of
  // ink rather than a photograph with a filter over it.
  const [palettes, setPalettes] = useState<Map<string, Palette>>(() => new Map());
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [cavity, setCavity] = useState(0);
  const [measured, setMeasured] = useState(0);

  // The deck is what is left under the heading and the tabs, down to the bottom of the window.
  // Measured rather than handed down, so the crate fills whatever room the page actually has.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const read = () => {
      const top = element.getBoundingClientRect().top;
      // A little air at the bottom too, so the page never grows a scrollbar by four pixels.
      setMeasured(Math.max(0, Math.round(window.innerHeight - top - 12)));
    };
    read();
    window.addEventListener("resize", read);
    const observer = new ResizeObserver(read);
    observer.observe(document.documentElement);
    return () => {
      window.removeEventListener("resize", read);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // The rail is mounted on the crate's right wall, so the records stop short of it.
    const read = () => setCavity(Math.max(0, element.clientWidth - RAIL_WIDTH));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const sleeve = sleeveFor(deckHeight ?? measured);
  const slots = slotsFor(cavity, sleeve);
  const entries = runFor(run, front, slots, sleeve);
  const frontItem = entries[0]?.item;
  const match = frontLetter(run, front);
  // The palettes read the small variant, because a spine is a strip of ink and its colour does
  // not need the 640. The exception is the record at the front: that sleeve is drawn at its
  // largest anyway, so its palette reads the file already decoded rather than a second one.
  const frontKey = frontItem?.kind === "artist" ? frontItem.key : undefined;
  const paletteArt = useMemo(() => cratePaletteArt(crate, frontKey), [crate, frontKey]);

  const spineKeys = entries.filter((entry) => entry.item.kind === "artist").map((entry) => entry.item.key).join("|");
  useEffect(() => {
    const controller = new AbortController();
    const pending = spineKeys.split("|").filter((key) => key && !palettes.has(key));
    if (!pending.length) return () => controller.abort();
    void Promise.all(pending.map(async (key) => {
      const next = await sampleCoverPalette(paletteArt.get(key), controller.signal);
      return next ? ([key, next] as const) : null;
    })).then((pairs) => {
      if (controller.signal.aborted) return;
      setPalettes((current) => {
        const merged = new Map(current);
        for (const pair of pairs) if (pair) merged.set(pair[0], pair[1]);
        return merged;
      });
    });
    return () => controller.abort();
    // palettes is read only to skip work already done; the keys decide when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteArt, spineKeys]);

  const flipTo = useCallback((index: number) => {
    const next = clampFront(run, index);
    if (controlledFront === undefined) setOwnFront(next);
    onFrontChangeRef.current?.(next);
  }, [run, controlledFront]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowLeft") flipTo(front - 1);
    else if (event.key === "ArrowRight") flipTo(front + 1);
    else if (event.key === "Home") flipTo(0);
    else if (event.key === "End") flipTo(run.length - 1);
    else if (event.key === "Enter" && frontItem?.kind === "artist") {
      const album = firstAlbumOf(crate, frontItem.key);
      if (album && onPull) onPull(album, front);
    } else return;
    event.preventDefault();
  };

  // One axis, one gesture: a wheel of any direction flips the run, never scrolls the page.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let carried = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      carried += (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * 1.5;
      const steps = Math.trunc(carried / 40);
      if (!steps) return;
      carried -= steps * 40;
      flipTo(frontRef.current + steps);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [flipTo]);

  const caption = frontItem?.kind === "artist"
    ? { name: frontItem.artist, records: frontItem.records }
    : null;

  return (
    <div className="crate-frame" ref={frame}>
    <div className="crate" style={{ "--sleeve": `${sleeve}px` } as React.CSSProperties}>
      <div
        className="crate-box"
        ref={box}
        role="listbox"
        aria-label="Artists, records standing in a crate"
        aria-activedescendant={frontItem ? `crate-${frontItem.key}` : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        <div className="crate-back" aria-hidden="true" />
        {loading ? (
          <div className="crate-skeletons" aria-hidden="true">
            {/* The same fan the loaded crate draws, from the left wall: the box never jumps
                when the list arrives. */}
            {Array.from({ length: Math.max(1, Math.floor(cavity / STRIP)) }, (_, index) => (
              <span key={index} className="crate-skeleton-strip" style={{ left: index * STRIP }} />
            ))}
          </div>
        ) : null}
        {!loading && entries.map((entry) => {
          const divider = entry.item.kind === "letter" ? entry.item : null;
          const artist = entry.item.kind === "artist" ? entry.item : null;
          const isLetter = divider !== null;
          const label = divider ? divider.letter : (artist?.artist ?? "");
          const image = entry.front && !isLetter ? art.get(entry.item.key) : undefined;
          const palette = isLetter ? undefined : palettes.get(entry.item.key);
          return (
            <div
              key={entry.item.key}
              id={`crate-${entry.item.key}`}
              role="option"
              aria-selected={entry.front}
              aria-label={divider ? `${divider.letter} divider` : `${label}, ${artist?.records ?? 0} records`}
              onClick={() => {
                // A click on a strip brings it to the front; a click on the front record pulls it
                // out. Nothing starts playing, because pulling is looking, not playing.
                if (entry.front) {
                  const album = artist ? firstAlbumOf(crate, artist.key) : null;
                  if (album && onPull) onPull(album, front);
                  return;
                }
                if (!isLetter) flipTo(front + (entries.indexOf(entry)));
              }}
              className={`crate-slot${entry.front ? " is-front" : ""}${isLetter ? " is-divider" : ""}`}
              style={{
                left: entry.x,
                width: entry.width,
                zIndex: isLetter ? 1.2 : 1,
                ...(palette && !entry.front
                  ? { "--spine-ink": palette.spineSurface } as React.CSSProperties
                  : null),
              }}
            >
              {/* A record with no art shows its spine and its name, which is what a slot without art is. */}
              <Artwork className="crate-art" src={image} draggable={false} />
              {divider ? (
                <span className="crate-letter">{divider.letter}</span>
              ) : (
                <span className="crate-name" style={label.length > 15 ? { fontSize: 9.5 } : undefined}>{label}</span>
              )}
            </div>
          );
        })}
        <div className="crate-lip" aria-hidden="true" />
        <div className={`crate-caption${failed ? " is-empty" : ""}`}>
          {loading ? (
            <>
              <span className="skeleton skeleton-bar" style={{ width: 180, height: 22 }} />
              <span className="skeleton skeleton-bar" style={{ width: 90, height: 16 }} />
            </>
          ) : caption ? (
            <>
              <strong>{caption.name}</strong>
              <span>{caption.records} {caption.records === 1 ? "record" : "records"}</span>
            </>
          ) : failed ? null : (
            <>
              <strong>No artists yet</strong>
              <span>Saved artists will stand here</span>
            </>
          )}
        </div>
        {failed ? (
          <div className="crate-failed" role="alert">
            <p>Couldn't load artists</p>
            <button className="key" onClick={onRetry}>Retry</button>
            <button className="text" onClick={() => window.location.reload()}>Reload the page</button>
          </div>
        ) : null}
      </div>
      <div className={`crate-rail${railOff ? " is-off" : ""}`} aria-label={railOff ? "Letter rail, unavailable while the crate is filed by record count" : "Jump to a letter"}>
        {SHELF_LETTERS.map((letter) => {
          // Sorted by count there is no letter to match, so every entry reads as unknown rather
          // than as a letter the crate does not hold: the difference is the truth of the reason.
          const state = railOff ? "unknown" : railState(crate.letters as LetterIndex, letterIndexStatus, letter, match);
          const target = railTarget(run, letter);
          return (
            <button
              key={letter}
              type="button"
              className={`crate-letter-key is-${state}`}
              aria-disabled={railOff || state === "empty" || undefined}
              tabIndex={railOff || state === "empty" ? -1 : 0}
              onClick={() => {
                if (!railOff && target !== null) flipTo(target);
              }}
            >
              {letter}
            </button>
          );
        })}
      </div>
    </div>
    </div>
  );
}

type LetterIndex = Crate["letters"];

/** The first record filed under an artist, which is what the front record shows. */
function firstAlbumOf(crate: Crate, artistKey: string): Album | null {
  const at = crate.items.findIndex((item: CrateItem) => item.key === artistKey);
  if (at < 0) return null;
  for (let index = at + 1; index < crate.items.length; index += 1) {
    const item = crate.items[index];
    if (item.kind === "album") return item.album;
    break;
  }
  return null;
}
