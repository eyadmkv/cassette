import { useEffect, useMemo, useRef, useState } from "react";
import { flyToDeck } from "./lib/flight";
import { packRows } from "./lib/wall";
import { SpineArt } from "./SpineArt";
import "./shelf.css";

export type ShelfItem = { id: string; name: string; by: string; image?: string; uri?: string };
export type Match = { uri: string; name: string };

/** Height of one plank and the tapes on it. */
const CASE_TOP = 56;
const PLANK_FOOT = 72;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A wall of planks, tapes spine out. Only the planks near the viewport are in the DOM. */
export function Shelf({

  label,
  items,
  find,
  onPlay,
  onOpen,
  onNearEnd,
  openDeck,
}: {
  label: string;
  items: ShelfItem[];
  /** For items with no Spotify URI: look the album up once it is pulled. */
  find?: (item: ShelfItem, signal: AbortSignal) => Promise<Match | null>;
  onPlay: (uri: string) => void;
  onOpen?: (item: ShelfItem) => void;
  onNearEnd?: () => void;
  openDeck: () => void;

}) {
  const wall = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, width: 0, height: 800, documentTop: 0 });
  const [focus, setFocus] = useState(0);
  const [pulled, setPulled] = useState<string | null>(null);
  const [settling, setSettling] = useState(true);
  const [match, setMatch] = useState<{ id: string; found: Match | null; error?: string } | null>(
    null,
  );
  const wantFocus = useRef(false);
  const nearEnd = useRef(onNearEnd);
  const findRef = useRef(find);
  useEffect(() => {
    nearEnd.current = onNearEnd;
    findRef.current = find;
  });


  const ids = items.map((entry) => entry.id).join("\n");
  const rows = useMemo(
    () => (view.width && ids ? packRows(ids.split("\n"), view.width) : []),
    [ids, view.width],
  );
  const pulledIndex = items.findIndex((item) => item.id === pulled);
  const item = pulledIndex < 0 ? undefined : items[pulledIndex];
  const rowOf = (index: number) =>
    rows.findIndex((row) => index >= row[0].index && index <= row[row.length - 1].index);

  const tapeHeight = Math.max(
    288,
    Math.min(560, view.height - view.documentTop - CASE_TOP - PLANK_FOOT),
  );
  const rowHeight = tapeHeight + CASE_TOP + PLANK_FOOT;
  const first = Math.max(0, Math.floor(-view.top / rowHeight) - 1);
  const last = Math.min(rows.length, Math.ceil((view.height - view.top) / rowHeight) + 1);

  useEffect(() => {
    if (!items.length) return;

    const timer = window.setTimeout(() => setSettling(false), 800);
    return () => window.clearTimeout(timer);
  }, [items.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const element = wall.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setView({
        top: rect.top,
        width: element.clientWidth,
        height: window.innerHeight,
        documentTop: rect.top + window.scrollY,
      });
    };
    measure();
    // The window does the scrolling, so momentum is the system's own.
    const observer = new ResizeObserver(measure);

    observer.observe(element);
    window.addEventListener("scroll", measure, { passive: true, capture: true });
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    if (rows.length && last >= rows.length - 1) nearEnd.current?.();
  }, [last, rows.length]);

  useEffect(() => {
    if (!item || item.uri || !findRef.current) return;

    const controller = new AbortController();
    setMatch(null);
    findRef.current(item, controller.signal).then(
      (found) => !controller.signal.aborted && setMatch({ id: item.id, found }),
      (error: Error) =>
        !controller.signal.aborted && setMatch({ id: item.id, found: null, error: error.message }),
    );
    return () => controller.abort();
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    wall.current?.querySelector<HTMLElement>(`[data-index="${focus}"]`)?.focus();
  }, [focus]);


  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(items.length - 1, index));
    if (next === focus) return;
    wantFocus.current = true;
    setFocus(next);
  };

  /** The tape on another plank that stands closest under or over this one. */
  const across = (planks: number) => {
    const from = rowOf(focus);
    if (from < 0) return focus;
    const x = rows[from][focus - rows[from][0].index].x;
    const row = rows[Math.max(0, Math.min(rows.length - 1, from + planks))];
    return row.reduce((best, tape) => (Math.abs(tape.x - x) < Math.abs(best.x - x) ? tape : best))
      .index;
  };


  const current = match && match.id === item?.id ? match : null;
  const uri = item?.uri ?? current?.found?.uri;

  const send = () => {
    const spine = wall.current?.querySelector<HTMLElement>(`[data-index="${pulledIndex}"]`);
    if (!spine || !item || !uri) return;
    // A pulled tape can be scrolled out of sight. Bring it back so the move starts on screen.
    const rect = spine.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) spine.scrollIntoView({ block: "center" });
    void flyToDeck(spine, openDeck, () => onPlay(uri));
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "Escape") return setPulled(null);

    if (!(event.target as Element).classList.contains("spine")) return;
    const page = Math.max(1, Math.floor(view.height / rowHeight));
    const steps: Record<string, () => number> = {
      ArrowLeft: () => focus - 1,
      ArrowRight: () => focus + 1,
      ArrowUp: () => across(-1),
      ArrowDown: () => across(1),
      PageUp: () => across(-page),
      PageDown: () => across(page),
      Home: () => 0,
      End: () => items.length - 1,
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    moveTo(steps[event.key]());
  };


  const shown = new Set<number>();
  for (let row = first; row < last; row += 1) shown.add(row);
  // The focused and pulled tapes stay mounted, so focus is never lost to scrolling.
  for (const index of [focus, pulledIndex]) {
    const row = index >= 0 ? rowOf(index) : -1;
    if (row >= 0) shown.add(row);
  }
  const still = reducedMotion();

  return (
    <div className="shelf" onKeyDown={onKeyDown}>
      <div
        className="wall"
        ref={wall}
        role="group"

        aria-label={label}
        style={{
          height: Math.max(1, rows.length) * rowHeight,
          "--row-height": `${rowHeight}px`,
          "--tape-height": `${tapeHeight}px`,
          "--case-top": `${CASE_TOP}px`,
        } as React.CSSProperties}
        onClick={(event) => {
          if (!(event.target as Element).closest(".spine")) setPulled(null);
        }}
      >
        {!rows.length && (
          <div className="wall-row" aria-hidden="true">
            <div className="shelf-back" />
            <div className="plank wood" />
          </div>
        )}
        {[...shown]
          .sort((a, b) => a - b)
          .map((rowIndex) => {
            const middle = view.top + rowIndex * rowHeight + rowHeight / 2;
            const near = still
              ? 0
              : Math.max(0, 1 - Math.abs(middle - view.height / 2) / (view.height / 2));
            return (
              <div
                key={rowIndex}
                className="wall-row"
                style={{ top: rowIndex * rowHeight, "--near": 1 + near * 0.02 } as React.CSSProperties}
              >
                <div className="shelf-back" aria-hidden="true" />
                <div className="plank wood" aria-hidden="true" />
                {rows[rowIndex].map(({ index, x, width, depth, tilt }) => {
                  const tape = items[index];
                  const out = tape.id === pulled;
                  // Tapes towards the ends of a plank sit a touch further from the light.
                  const far = Math.min(1, Math.abs(x / view.width - 0.5) * 2);
                  return (
                    <div
                      key={tape.id}
                      className={`shelf-slot${out ? " is-pulled" : ""}${settling ? " settle" : ""}`}
                      style={
                        {

                          left: x,
                          width,
                          "--far": far,
                          "--depth": `${depth}px`,
                          "--tilt": `${tilt}deg`,
                          animationDelay: `${Math.min(index, 30) * 16}ms`,
                          zIndex: 10 - depth,
                        } as React.CSSProperties
                      }
                    >
                      <button
                        type="button"
                        className="spine"
                        data-index={index}
                        tabIndex={index === Math.min(focus, items.length - 1) ? 0 : -1}
                        aria-pressed={out}
                        aria-label={tape.by ? `${tape.name}, ${tape.by}` : tape.name}
                        onFocus={() => setFocus(index)}
                        onClick={(event) => {

                          // detail is 0 for Enter and Space: a second press sends the tape.
                          if (out && event.detail === 0) send();
                          else setPulled(out ? null : tape.id);
                        }}
                      >
                        <span className="tape-face">
                          <SpineArt url={tape.image} title={tape.name} artist={tape.by} />
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
      </div>


      <div className="jcard" aria-live="polite">
        {item && (
          <>
            <h2 dir="auto">{item.name}</h2>
            {item.by && <p dir="auto">{item.by}</p>}
            {!item.uri && (
              <p className="fine" dir="auto">
                {!current
                  ? "Looking on Spotify…"
                  : (current.error ??
                    (current.found
                      ? `On Spotify as “${current.found.name}”`
                      : "Spotify has no match for this album."))}
              </p>
            )}

            <div className="row">
              <button type="button" className="key" disabled={!uri} onClick={send}>
                Send to deck
              </button>
              {onOpen && (
                <button type="button" className="key" onClick={() => onOpen(item)}>
                  Open
                </button>
              )}
              <button type="button" className="key" onClick={() => setPulled(null)}>
                Put back
              </button>
            </div>
          </>
        )}
      </div>

    </div>
  );
}
