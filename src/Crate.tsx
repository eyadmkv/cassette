import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Album } from "./lib/spotify/types";
import type { Crate, CrateItem } from "./lib/crate";
import {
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
};

/**
 * The crate: records standing in a wooden box, spines out, one record at the front showing its
 * art. One axis only. The wheel, the drag and the arrow keys all flip it, and nothing else on the
 * page moves when they do.
 */
export function Crate({ crate, deckHeight, letterIndexStatus = "complete", onPull, initialFront = 0 }: CrateProps) {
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

  const [front, setFront] = useState(() => clampFront(run, initialFront));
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
    const read = () => setCavity(element.clientWidth);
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

  const flipTo = useCallback((index: number) => setFront(clampFront(run, index)), [run]);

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
      setFront((current) => clampFront(run, current + steps));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [run]);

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
        {entries.map((entry) => {
          const divider = entry.item.kind === "letter" ? entry.item : null;
          const artist = entry.item.kind === "artist" ? entry.item : null;
          const isLetter = divider !== null;
          const label = divider ? divider.letter : (artist?.artist ?? "");
          // Every spine carries the first cover of the artist it stands for: a crate of blank
          // white paper reads as a box of empty sleeves.
          const image = isLetter ? undefined : art.get(entry.item.key);
          return (
            <div
              key={entry.item.key}
              id={`crate-${entry.item.key}`}
              role="option"
              aria-selected={entry.front}
              aria-label={divider ? `${divider.letter} divider` : `${label}, ${artist?.records ?? 0} records`}
              className={`crate-slot${entry.front ? " is-front" : ""}${isLetter ? " is-divider" : ""}`}
              style={{ left: entry.x, width: entry.width, zIndex: isLetter ? 1.2 : 1 }}
            >
              {image ? <img className="crate-art" src={image} alt="" draggable={false} /> : null}
              {divider ? (
                <span className="crate-letter">{divider.letter}</span>
              ) : (
                <span className="crate-name">{label}</span>
              )}
            </div>
          );
        })}
        <div className="crate-lip" aria-hidden="true" />
        <div className="crate-caption">
          {caption ? (
            <>
              <strong>{caption.name}</strong>
              <span>{caption.records} {caption.records === 1 ? "record" : "records"}</span>
            </>
          ) : (
            <strong>No artists yet</strong>
          )}
        </div>
      </div>
      <div className="crate-rail" aria-label="Jump to a letter">
        {SHELF_LETTERS.map((letter) => {
          const state = railState(crate.letters as LetterIndex, letterIndexStatus, letter, match);
          const target = railTarget(run, letter);
          return (
            <button
              key={letter}
              type="button"
              className={`crate-letter-key is-${state}`}
              aria-disabled={state === "empty" || undefined}
              tabIndex={state === "empty" ? -1 : 0}
              onClick={() => target !== null && flipTo(target)}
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
