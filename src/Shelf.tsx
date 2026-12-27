import { useEffect, useMemo, useRef, useState } from "react";
import { flyToDeck } from "./lib/flight";
import { packRows, restoreFocusIndex, visibleRange } from "./lib/wall";
import { SpineArt } from "./SpineArt";
import "./shelf.css";

export type ShelfItem = { id: string; name: string; by: string; image?: string; spineImage?: string; uri?: string };
export type Match = { uri: string; name: string };

const CASE_TOP = 56;
const PLANK_FOOT = 72;
const ITEM_PITCH = 160;
const OVERSCAN = 280;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One long, virtualized rack. Only the tapes near the horizontal viewport are mounted. */
export function Shelf({
  label,
  items,
  find,
  onPlay,
  onPlayItem,
  onOpen,
  onNearEnd,
  openDeck,
}: {
  label: string;
  items: ShelfItem[];
  /** For items with no Spotify URI: look the album up once it is pulled. */
  find?: (item: ShelfItem, signal: AbortSignal) => Promise<Match | null>;
  onPlay: (uri: string) => void;
  onPlayItem?: (item: ShelfItem) => void;
  onOpen?: (item: ShelfItem) => void;
  onNearEnd?: () => void;
  openDeck: () => void;
}) {
  const wall = useRef<HTMLDivElement>(null);
  const measureRef = useRef<() => void>(() => {});
  const drag = useRef<{
    pointerId: number;
    startX: number;
    lastX: number;
    lastAt: number;
    startScroll: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const restoredPosition = useRef(false);
  const momentumFrame = useRef<number | null>(null);
  const [view, setView] = useState({ top: 0, width: 0, height: 800, documentTop: 0, scrollLeft: 0 });
  const [focus, setFocus] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(`cassette-shelf-focus:${label}`) ?? "null") as { index?: unknown } | null;
      return saved && typeof saved.index === "number" && Number.isSafeInteger(saved.index) && saved.index >= 0 ? saved.index : 0;
    } catch {
      return 0;
    }
  });
  const focusRecord = useRef<{ id?: string; index: number } | null>(null);
  const [pulled, setPulled] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const [settling, setSettling] = useState(true);
  const [match, setMatch] = useState<{ id: string; found: Match | null; error?: string } | null>(null);
  const nearEnd = useRef(onNearEnd);
  const findRef = useRef(find);
  const scrollKey = `cassette-shelf-scroll:${label}`;
  const focusKey = `cassette-shelf-focus:${label}`;

  const saveFocus = (index: number, id = items[index]?.id) => {
    const record = { id, index };
    focusRecord.current = record;
    try {
      sessionStorage.setItem(focusKey, JSON.stringify(record));
    } catch {
      // The shelf remains usable when session storage is unavailable.
    }
    setFocus(index);
  };

  useEffect(() => {
    nearEnd.current = onNearEnd;
    findRef.current = find;
  });

  const ids = useMemo(() => items.map((entry) => entry.id).join("\n"), [items]);
  const indexById = useMemo(() => new Map(items.map((entry, index) => [entry.id, index])), [items]);
  const placements = useMemo(() => {
    if (!items.length) return [];
    const width = Math.max(view.width, items.length * ITEM_PITCH + 24);
    return packRows(ids.split("\n"), width)[0] ?? [];
  }, [ids, items.length, view.width]);
  const lastPlacement = placements[placements.length - 1];
  const contentWidth = Math.max(view.width, lastPlacement ? lastPlacement.x + lastPlacement.width + 12 : 1);
  const pulledIndex = pulled ? (indexById.get(pulled) ?? -1) : -1;
  const item = pulledIndex < 0 ? undefined : items[pulledIndex];
  const tapeHeight = Math.max(288, Math.min(560, view.height - view.documentTop - CASE_TOP - PLANK_FOOT));
  const rowHeight = tapeHeight + CASE_TOP + PLANK_FOOT;
  const visible = visibleRange(
    placements,
    Math.max(0, view.scrollLeft - OVERSCAN),
    view.scrollLeft + view.width + OVERSCAN,
  );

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
        scrollLeft: element.scrollLeft,
      });
    };
    measureRef.current = measure;
    const onScroll = () => {
      try {
        sessionStorage.setItem(scrollKey, String(element.scrollLeft));
      } catch {
        // A blocked session store must not stop shelf navigation.
      }
      measure();
    };
    const onWheel = (event: WheelEvent) => {
      if (element.scrollWidth <= element.clientWidth) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? element.clientWidth : 1;
      element.scrollLeft += event.deltaY * scale;
    };

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", measure, { passive: true, capture: true });
    window.addEventListener("resize", measure);
    return () => {
      try {
        sessionStorage.setItem(scrollKey, String(element.scrollLeft));
      } catch {
        // The in-memory shelf can still close when session storage is unavailable.
      }
      observer.disconnect();
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
      measureRef.current = () => {};
    };
  }, [scrollKey]);

  useEffect(() => {
    const element = wall.current;
    if (!element || !view.width || !contentWidth || restoredPosition.current) return;
    try {
      const saved = Number(sessionStorage.getItem(scrollKey));
      if (Number.isFinite(saved) && saved > 0) element.scrollLeft = saved;
    } catch {
      // Continue from the start when session storage is unavailable.
    }
    restoredPosition.current = true;
    measureRef.current();
  }, [contentWidth, scrollKey, view.width]);

  useEffect(() => {
    if (!items.length) return;
    if (!focusRecord.current) {
      try {
        focusRecord.current = JSON.parse(sessionStorage.getItem(focusKey) ?? "null") as { id?: string; index: number } | null;
      } catch {
        focusRecord.current = null;
      }
    }
    const saved = focusRecord.current;
    if (!saved) return;
    const restored = restoreFocusIndex(items.map((entry) => entry.id), saved);
    if (saved.id && !indexById.has(saved.id) && saved.index >= items.length) return;
    if (restored !== focus) setFocus(restored);
    focusRecord.current = { id: items[restored]?.id, index: restored };
    try {
      sessionStorage.setItem(focusKey, JSON.stringify(focusRecord.current));
    } catch {
      // The shelf remains usable when session storage is unavailable.
    }
  }, [focus, focusKey, ids, indexById, items]);

  useEffect(() => {
    if (items.length && visible.end >= items.length - 1) nearEnd.current?.();
  }, [items.length, visible.end]);

  useEffect(() => {
    if (!item || item.uri || !findRef.current) return;
    const controller = new AbortController();
    setMatch(null);
    findRef.current(item, controller.signal).then(
      (found) => !controller.signal.aborted && setMatch({ id: item.id, found }),
      (error: Error) => !controller.signal.aborted && setMatch({ id: item.id, found: null, error: error.message }),
    );
    return () => controller.abort();
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const element = wall.current;
    if (!element) return;
    const focused = element.querySelector<HTMLElement>(`[data-index="${focus}"]`);
    focused?.focus({ preventScroll: true });
  }, [focus, visible.start, visible.end]);

  const ensureVisible = (index: number) => {
    const element = wall.current;
    const placement = placements[index];
    if (!element || !placement) return;
    const left = element.scrollLeft;
    const right = left + element.clientWidth;
    const inset = 16;
    if (placement.x < left + inset) element.scrollLeft = Math.max(0, placement.x - inset);
    else if (placement.x + placement.width > right - inset) {
      element.scrollLeft = placement.x + placement.width - element.clientWidth + inset;
    }
  };

  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(items.length - 1, index));
    if (next === focus) return;
    ensureVisible(next);
    saveFocus(next);
  };

  const itemPage = Math.max(1, Math.floor(view.width / ITEM_PITCH));
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (sendingRef.current || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "Escape") return setPulled(null);
    if (!(event.target as Element).classList.contains("spine")) return;
    const steps: Record<string, () => number> = {
      ArrowLeft: () => focus - 1,
      ArrowRight: () => focus + 1,
      ArrowUp: () => focus - itemPage,
      ArrowDown: () => focus + itemPage,
      PageUp: () => focus - itemPage,
      PageDown: () => focus + itemPage,
      Home: () => 0,
      End: () => items.length - 1,
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    moveTo(steps[event.key]());
  };

  const current = match && match.id === item?.id ? match : null;
  const uri = item?.uri ?? current?.found?.uri;
  const send = async () => {
    if (sendingRef.current) return;
    const element = wall.current;
    const spine = element?.querySelector<HTMLElement>(`[data-index="${pulledIndex}"]`);
    if (!element || !spine || !item || !uri) return;
    sendingRef.current = true;
    setSending(item.id);
    ensureVisible(pulledIndex);
    try {
      await flyToDeck(spine, openDeck, () => {
        onPlayItem?.(item);
        onPlay(uri);
      }, {
        title: item.name,
        artist: item.by,
        artworkUrl: item.image,
      });
    } finally {
      sendingRef.current = false;
      setSending(null);
    }
  };

  const startMomentum = (velocity: number) => {
    if (reducedMotion() || Math.abs(velocity) < 0.08) return;
    let last = performance.now();
    const step = (now: number) => {
      const element = wall.current;
      if (!element) return;
      const elapsed = Math.min(32, now - last);
      last = now;
      const max = element.scrollWidth - element.clientWidth;
      const next = Math.max(0, Math.min(max, element.scrollLeft + velocity * elapsed));
      element.scrollLeft = next;
      velocity *= Math.exp(-elapsed / 260);
      if (Math.abs(velocity) > 0.025 && next > 0 && next < max) momentumFrame.current = requestAnimationFrame(step);
      else momentumFrame.current = null;
    };
    momentumFrame.current = requestAnimationFrame(step);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType !== "mouse") return;
    if (momentumFrame.current !== null) cancelAnimationFrame(momentumFrame.current);
    const element = wall.current;
    if (!element || element.scrollWidth <= element.clientWidth) return;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      lastX: event.clientX,
      lastAt: performance.now(),
      startScroll: element.scrollLeft,
      velocity: 0,
      moved: false,
    };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const element = wall.current;
    if (!state || !element || state.pointerId !== event.pointerId) return;
    const delta = event.clientX - state.startX;
    if (!state.moved && Math.abs(delta) < 5) return;
    if (!state.moved) {
      state.moved = true;
      element.setPointerCapture(event.pointerId);
      element.classList.add("is-dragging");
    }
    const now = performance.now();
    const elapsed = Math.max(1, now - state.lastAt);
    state.velocity = Math.max(-2.5, Math.min(2.5, -(event.clientX - state.lastX) / elapsed));
    state.lastX = event.clientX;
    state.lastAt = now;
    event.preventDefault();
    const max = element.scrollWidth - element.clientWidth;
    element.scrollLeft = Math.max(0, Math.min(max, state.startScroll - delta));
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const element = wall.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    element?.classList.remove("is-dragging");
    if (state.moved) {
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 250);
      startMomentum(state.velocity);
    }
  };

  const still = reducedMotion();
  const visibleIndices = new Set<number>();
  for (let index = visible.start; index < visible.end; index += 1) visibleIndices.add(index);
  for (const index of [focus, pulledIndex]) {
    if (index >= 0 && index < items.length) visibleIndices.add(index);
  }
  const backdropWidth = Math.max(view.width, 1);

  return (
    <div className="shelf" onKeyDown={onKeyDown}>
      <div
        className="wall"
        ref={wall}
        role="group"
        aria-label={label}
        style={{
          height: rowHeight,
          "--row-height": `${rowHeight}px`,
          "--tape-height": `${tapeHeight}px`,
          "--case-top": `${CASE_TOP}px`,
        } as React.CSSProperties}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            event.preventDefault();
            event.stopPropagation();
            suppressClick.current = false;
            return;
          }
          if (!(event.target as Element).closest(".spine")) setPulled(null);
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="wall-content" style={{ width: contentWidth, height: rowHeight }}>
          <div className="rack-backdrop" style={{ width: backdropWidth, height: rowHeight }} aria-hidden="true">
            <div className="shelf-back" />
            <div className="plank wood" />
          </div>
          {[...visibleIndices]
            .sort((a, b) => a - b)
            .map((index) => {
              const placement = placements[index];
              const tape = items[index];
              if (!placement || !tape) return null;
              const out = tape.id === pulled;
              const center = placement.x + placement.width / 2 - view.scrollLeft;
              const near = view.width ? Math.max(0, 1 - Math.abs(center - view.width / 2) / (view.width / 2)) : 0;
              const far = view.width ? Math.min(1, Math.abs(center / view.width - 0.5) * 2) : 0;
              return (
                <div
                  key={tape.id}
                  className={`shelf-slot${out ? " is-pulled" : ""}${settling ? " settle" : ""}`}
                  style={{
                    left: placement.x,
                    width: placement.width,
                    "--near": 1 + (still ? 0 : near * 0.02),
                    "--far": far,
                    "--depth": `${placement.depth}px`,
                    "--tilt": `${placement.tilt}deg`,
                    animationDelay: `${Math.min(index, 30) * 16}ms`,
                    zIndex: 10 - placement.depth,
                  } as React.CSSProperties}
                >
                  <button
                    type="button"
                    className="spine"
                    data-index={index}
                    disabled={sending !== null}
                    tabIndex={index === Math.min(focus, items.length - 1) ? 0 : -1}
                    aria-pressed={out}
                    aria-label={tape.by ? `${tape.name}, ${tape.by}` : tape.name}
                    onFocus={() => saveFocus(index)}
                    onClick={(event) => {
                      if (out && event.detail === 0) send();
                      else setPulled(out ? null : tape.id);
                    }}
                  >
                    <span className="tape-face">
                      <SpineArt url={tape.spineImage ?? tape.image} title={tape.name} artist={tape.by} />
                    </span>
                  </button>
                </div>
              );
            })}
        </div>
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
                    (current.found ? `On Spotify as “${current.found.name}”` : "Spotify has no match for this album."))}
              </p>
            )}
            <div className="row">
              <button type="button" className="key" disabled={!uri || sending !== null} aria-busy={sending === item.id} onClick={() => void send()}>
                {sending === item.id ? "Sending…" : "Send to deck"}
              </button>
              {onOpen && <button type="button" className="key" disabled={sending !== null} onClick={() => onOpen(item)}>Open</button>}
              <button type="button" className="key" disabled={sending !== null} onClick={() => setPulled(null)}>Put back</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
