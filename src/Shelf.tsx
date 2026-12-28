import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flyToDeck } from "./lib/flight";
import { rackLayout, restoreFocusIndex, tapeWidth, visibleRows } from "./lib/wall";
import {
  appendShelfQuery,
  findShelfPrefix,
  firstShelfLetter,
  letterAvailability,
  nextShelfLetter,
  SHELF_HOLD_DELAY_MS,
  SHELF_HOLD_REPEAT_MS,
  SHELF_LETTERS,
  SHELF_QUERY_IDLE_MS,
  type LetterIndex,
  type LetterIndexState,
  type ShelfLetter,
} from "./lib/shelf-index";
import { SpineArt } from "./SpineArt";
import type { LabelIntensity } from "./lib/shelf-settings";
import "./shelf.css";

export type ShelfItem = {
  id: string;
  name: string;
  by: string;
  image?: string;
  spineImage?: string;
  uri?: string;
  /** How many tracks the item holds, which sets how wide its tape stands. Unknown until loaded. */
  trackCount?: number;
  /**
   * A playlist has no cover to print on, so its tape wears a paper label instead of art; a local
   * item with no artwork is a cassette in a case with no insert printed, which is `blank`.
   */
  face?: "art" | "paper" | "blank";
  /** A local tape is undyed with a hand-cut insert, so its case shows a bare lip above the art. */
  source?: "spotify" | "local";
  /** The folder a local tape came from, relative to the folder the person picked. */
  folder?: string;
  /** How many discs a local album has; the spine prints the disc letter only when there is more than one. */
  sides?: number;
  /** The spine's third line, or null to drop it. Undefined keeps the factory print. */
  side?: string | null;
  /** True when the name was written by a person rather than printed by a plant. */
  written?: boolean;
  /** How many of this album's tracks exist on this computer, when a local copy merged into it. */
  onThisComputer?: number;
  /** The spine's second line when the item has no artist to name, such as a playlist's track count. */
  subtitle?: string;
};
export type Match = { uri: string; name: string };

const ITEM_PITCH = 119;
/** The letter dock's column at the wall's right end. */
const DOCK_WIDTH = 28;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One long, virtualized rack. Only the tapes near the horizontal viewport are mounted. */
export function Shelf({
  label,
  items,
  find,
  onPlay,
  onPlayItem,
  onOpen,
  openDeck,
  totalItems,
  letterIndex,
  letterIndexStatus,
  letterIndexMessage,
  resumeLetterIndex,
  canResumeLetterIndex,
  labelIntensity = "medium",
  playOnPull = true,
  rememberPosition = true,
  letterRail = true,
}: {
  label: string;
  items: ShelfItem[];
  /** For items with no Spotify URI: look the album up once it is pulled. */
  find?: (item: ShelfItem, signal: AbortSignal) => Promise<Match | null>;
  onPlay: (uri: string) => void;
  onPlayItem?: (item: ShelfItem) => void;
  onOpen?: (item: ShelfItem) => void;
  openDeck: () => void;
  totalItems?: number;
  letterIndex: LetterIndex;
  letterIndexStatus: LetterIndexState;
  letterIndexMessage?: string;
  resumeLetterIndex?: () => void;
  canResumeLetterIndex?: boolean;
  labelIntensity?: LabelIntensity;
  playOnPull?: boolean;
  rememberPosition?: boolean;
  /** The A-Z rail jumps by letter through albums; a shelf of mixtapes leaves it out. */
  letterRail?: boolean;
}) {
  const wall = useRef<HTMLDivElement>(null);
  const measureRef = useRef<() => void>(() => {});
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastAt: number;
    startScroll: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const restoredPosition = useRef(false);
  const momentumFrame = useRef<number | null>(null);
  const [view, setView] = useState({ width: 0, height: 0, scrollTop: 0 });
  const [focus, setFocus] = useState(() => {
    if (!rememberPosition) return 0;
    try {
      const saved = JSON.parse(localStorage.getItem(`cassette-shelf-focus:${label}`) ?? "null") as { index?: unknown } | null;
      return saved && typeof saved.index === "number" && Number.isSafeInteger(saved.index) && saved.index >= 0 ? saved.index : 0;
    } catch {
      return 0;
    }
  });
  const focusRecord = useRef<{ id?: string; index: number } | null>(null);
  const pendingJumpFocus = useRef<number | null>(null);
  const [pulled, setPulled] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const alphabetRoot = useRef<HTMLDivElement>(null);
  const alphabetOpenRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pointerFocusRef = useRef<HTMLElement | null>(null);
  const jumpedThisOpen = useRef(false);
  const queryRef = useRef("");
  const lastQueryAt = useRef(0);
  const queryTimer = useRef<number | null>(null);
  const messageTimer = useRef<number | null>(null);
  const jumpTimer = useRef<number | null>(null);
  const chipTimer = useRef<number | null>(null);
  const holdKey = useRef<string | null>(null);
  const holdDelayTimer = useRef<number | null>(null);
  const holdRepeatTimer = useRef<number | null>(null);
  const programmaticScrollUntil = useRef(0);
  const closeAlphabetRef = useRef<(restoreBeforeJump?: boolean) => void>(() => {});
  const openAlphabetRef = useRef<() => void>(() => {});
  const beginLetterQueryRef = useRef<(key: string, fresh?: boolean) => void>(() => {});
  const stepLetterRef = useRef<(direction: -1 | 1) => void>(() => {});
  const [alphabetOpen, setAlphabetOpen] = useState(false);
  const [alphabetMessage, setAlphabetMessage] = useState("");
  const [activeLetter, setActiveLetter] = useState<ShelfLetter>("A");
  const activeLetterRef = useRef<ShelfLetter>("A");
  const [jumpTarget, setJumpTarget] = useState<number | null>(null);
  const [landingChip, setLandingChip] = useState(false);
  const [letterStepping, setLetterStepping] = useState(false);
  const [settling, setSettling] = useState(true);
  const [match, setMatch] = useState<{ id: string; found: Match | null; error?: string } | null>(null);
  const findRef = useRef(find);
  const scrollKey = `cassette-shelf-scroll:${label}`;
  const focusKey = `cassette-shelf-focus:${label}`;
  const slotCount = Math.max(items.length, totalItems ?? 0);

  const saveFocus = (index: number, id = items[index]?.id) => {
    if (pendingJumpFocus.current !== null && pendingJumpFocus.current !== index) pendingJumpFocus.current = null;
    const record = { id, index };
    focusRecord.current = record;
    if (rememberPosition) {
      try {
        localStorage.setItem(focusKey, JSON.stringify(record));
      } catch {
        // The shelf remains usable when browser storage is unavailable.
      }
    }
    setFocus(index);
  };

  const focusJumpTarget = (index: number) => {
    const root = wall.current;
    const tape = root?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    const placeholder = root?.querySelector<HTMLElement>(`[data-placeholder-index="${index}"]`);
    (tape ?? placeholder)?.focus({ preventScroll: true });
    if (tape) pendingJumpFocus.current = null;
  };

  useEffect(() => {
    findRef.current = find;
  });

  const indexById = useMemo(() => new Map(items.map((entry, index) => [entry.id, index])), [items]);
  const layoutIds = useMemo(() => Array.from({ length: slotCount }, (_, index) => `shelf-slot-${index}`), [slotCount]);
  // The rack wraps: rows of tapes standing on planks, the rows stacked down the wall. Tape
  // height comes from the row height, and the row count from the height the window gives.
  const layout = useMemo(() => {
    if (!slotCount) return { rows: [], placements: [], tapeHeight: 0, pitch: 0, contentHeight: 1 };
    // The letter dock keeps its column at the right end of every row, so no tape is ever
    // reachable only by scrolling under it.
    return rackLayout(
      layoutIds,
      Math.max(0, view.width),
      view.height,
      (id, index) => tapeWidth(id, items[index]?.trackCount),
      undefined,
      letterRail ? DOCK_WIDTH : 0,
    );
  }, [items, layoutIds, letterRail, slotCount, view.width, view.height]);
  const { placements, tapeHeight, pitch, contentHeight } = layout;
  const pulledIndex = pulled ? (indexById.get(pulled) ?? -1) : -1;
  const item = pulledIndex < 0 ? undefined : items[pulledIndex];
  const rowsInView = visibleRows(layout.rows, pitch, view.scrollTop, view.scrollTop + view.height);
  const visible = rowsInView.length
    ? { start: rowsInView[0].placed[0].index, end: rowsInView[rowsInView.length - 1].placed[rowsInView[rowsInView.length - 1].placed.length - 1].index + 1 }
    : { start: 0, end: 0 };

  const showAlphabetMessage = (message: string) => {
    setAlphabetMessage(message);
    if (messageTimer.current !== null) window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setAlphabetMessage(""), 900);
  };

  const clearLetterBuffer = () => {
    if (queryTimer.current !== null) window.clearTimeout(queryTimer.current);
    queryTimer.current = null;
    queryRef.current = "";
    lastQueryAt.current = 0;
  };

  const stopLetterStepping = () => {
    if (holdDelayTimer.current !== null) window.clearTimeout(holdDelayTimer.current);
    if (holdRepeatTimer.current !== null) window.clearInterval(holdRepeatTimer.current);
    holdDelayTimer.current = null;
    holdRepeatTimer.current = null;
    holdKey.current = null;
    setLetterStepping(false);
  };

  const setCurrentLetter = (letter: ShelfLetter) => {
    activeLetterRef.current = letter;
    setActiveLetter(letter);
  };

  const closeAlphabet = (restoreBeforeJump = false) => {
    if (!alphabetOpenRef.current) return;
    const hadJump = jumpedThisOpen.current;
    const active = document.activeElement;
    const focusWasInDock = active instanceof HTMLElement && alphabetRoot.current?.contains(active);
    alphabetOpenRef.current = false;
    setAlphabetOpen(false);
    stopLetterStepping();
    clearLetterBuffer();
    if (messageTimer.current !== null) window.clearTimeout(messageTimer.current);
    if (jumpTimer.current !== null) window.clearTimeout(jumpTimer.current);
    if (chipTimer.current !== null) window.clearTimeout(chipTimer.current);
    messageTimer.current = jumpTimer.current = chipTimer.current = null;
    setAlphabetMessage("");
    setJumpTarget(null);
    setLandingChip(false);
    if (!hadJump && (restoreBeforeJump || focusWasInDock)) {
      previousFocusRef.current?.focus({ preventScroll: true });
    } else if (focusWasInDock && hadJump) {
      focusJumpTarget(focus);
    }
    previousFocusRef.current = null;
    jumpedThisOpen.current = false;
  };
  closeAlphabetRef.current = closeAlphabet;

  const openAlphabet = () => {
    if (alphabetOpenRef.current) return;
    const previous = pointerFocusRef.current ?? document.activeElement;
    previousFocusRef.current = previous instanceof HTMLElement ? previous : null;
    pointerFocusRef.current = null;
    jumpedThisOpen.current = false;
    clearLetterBuffer();
    setAlphabetMessage("");
    const focused = items[Math.max(0, Math.min(items.length - 1, focus))];
    const letter = focused ? firstShelfLetter(focused.name) ?? "A" : "A";
    setCurrentLetter(letter);
    alphabetOpenRef.current = true;
    setAlphabetOpen(true);
    window.requestAnimationFrame(() => {
      alphabetRoot.current?.querySelector<HTMLButtonElement>(`[data-letter="${letter}"]`)?.focus({ preventScroll: true });
    });
  };
  openAlphabetRef.current = openAlphabet;

  const jumpToIndex = (index: number, query: string) => {
    if (sendingRef.current) return false;
    if (index < 0 || index >= slotCount) {
      showAlphabetMessage(letterIndexStatus === "complete" ? `No match for “${query}”.` : `Still indexing “${query}”.`);
      return false;
    }
    const element = wall.current;
    const placement = placements[index];
    const target = items[index];
    if (!element || !placement) {
      showAlphabetMessage(`Still indexing “${query}”.`);
      return false;
    }
    // The rail lands on the row the letter starts in, not on a column position.
    const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
    const nextTop = Math.max(0, Math.min(maxScroll, (placement.y ?? 0) - 20));
    programmaticScrollUntil.current = performance.now() + 120;
    element.scrollTop = nextTop;
    measureRef.current();
    setPulled(null);
    pendingJumpFocus.current = index;
    saveFocus(index, target?.id);
    jumpedThisOpen.current = true;
    setJumpTarget(index);
    setLandingChip(true);
    setAlphabetMessage("");
    window.requestAnimationFrame(() => focusJumpTarget(index));
    if (jumpTimer.current !== null) window.clearTimeout(jumpTimer.current);
    if (chipTimer.current !== null) window.clearTimeout(chipTimer.current);
    jumpTimer.current = window.setTimeout(() => setJumpTarget((current) => current === index ? null : current), 400);
    chipTimer.current = window.setTimeout(() => setLandingChip(false), 900);
    return true;
  };

  const beginLetterQuery = (key: string, fresh = false) => {
    const now = performance.now();
    const query = fresh
      ? key.toUpperCase()
      : appendShelfQuery(queryRef.current, key, lastQueryAt.current, now);
    queryRef.current = query;
    lastQueryAt.current = now;
    const letter = firstShelfLetter(query);
    if (!letter) return;
    setCurrentLetter(letter);
    if (query.length === 1) {
      const availability = letterAvailability(letterIndex, letterIndexStatus, letter);
      if (availability === "match") {
        const firstIndex = letterIndex[letter]?.firstIndex;
        if (firstIndex !== undefined && jumpToIndex(firstIndex, query)) {
          if (queryTimer.current !== null) window.clearTimeout(queryTimer.current);
          queryTimer.current = window.setTimeout(clearLetterBuffer, SHELF_QUERY_IDLE_MS);
          return;
        }
      }
      showAlphabetMessage(availability === "empty"
        ? `No saved albums start with ${letter}.`
        : letterIndexStatus === "partial"
          ? `The index is partial; ${letter} is still unknown.`
          : `Still indexing ${letter}.`);
    } else {
      const match = findShelfPrefix(items, query);
      if (match >= 0) {
        jumpToIndex(match, query);
        if (queryTimer.current !== null) window.clearTimeout(queryTimer.current);
        queryTimer.current = window.setTimeout(clearLetterBuffer, SHELF_QUERY_IDLE_MS);
        return;
      }
      const availability = letterAvailability(letterIndex, letterIndexStatus, letter);
      showAlphabetMessage(letterIndexStatus === "complete" && availability !== "unknown"
        ? `No match for “${query}”.`
        : letterIndexStatus === "partial"
          ? `The index is partial; “${query}” is not in the scanned albums.`
          : `Still indexing “${query}”.`);
    }
    if (queryTimer.current !== null) window.clearTimeout(queryTimer.current);
    queryTimer.current = window.setTimeout(clearLetterBuffer, SHELF_QUERY_IDLE_MS);
  };
  beginLetterQueryRef.current = beginLetterQuery;

  const stepLetter = (direction: -1 | 1) => {
    const next = nextShelfLetter(letterIndex, letterIndexStatus, activeLetterRef.current, direction);
    if (next !== activeLetterRef.current) beginLetterQuery(next, true);
  };
  stepLetterRef.current = stepLetter;

  useEffect(() => {
    const editableTarget = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'));
    const onKeyDown = (event: KeyboardEvent) => {
      if (editableTarget(event.target) || sendingRef.current) return;
      if (event.key === "/" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        if (alphabetOpenRef.current) closeAlphabetRef.current();
        else openAlphabetRef.current();
        return;
      }
      if (!alphabetOpenRef.current) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeAlphabetRef.current(!jumpedThisOpen.current);
        return;
      }
      if (holdKey.current === event.key && event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const inStrip = event.target instanceof Element && Boolean(event.target.closest(".alphabet-strip"));
      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && inStrip) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || holdKey.current) return;
        const key = event.key;
        holdKey.current = key;
        setLetterStepping(true);
        const step = () => stepLetterRef.current(key === "ArrowRight" ? 1 : -1);
        step();
        holdDelayTimer.current = window.setTimeout(() => {
          if (holdKey.current === key) holdRepeatTimer.current = window.setInterval(step, SHELF_HOLD_REPEAT_MS);
        }, SHELF_HOLD_DELAY_MS);
        return;
      }
      if (/^[a-z]$/i.test(event.key) && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) beginLetterQueryRef.current(event.key);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (holdKey.current === event.key) stopLetterStepping();
    };
    const onWindowBlur = () => stopLetterStepping();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onWindowBlur);
      stopLetterStepping();
      if (queryTimer.current !== null) window.clearTimeout(queryTimer.current);
      if (messageTimer.current !== null) window.clearTimeout(messageTimer.current);
      if (jumpTimer.current !== null) window.clearTimeout(jumpTimer.current);
      if (chipTimer.current !== null) window.clearTimeout(chipTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!items.length) return;
    const timer = window.setTimeout(() => setSettling(false), 800);
    return () => window.clearTimeout(timer);
  }, [items.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const element = wall.current;
    if (!element) return;
    const measure = () => {
      setView({
        width: element.clientWidth,
        height: element.clientHeight,
        scrollTop: element.scrollTop,
      });
    };
    measureRef.current = measure;
    const onScroll = () => {
      if (performance.now() > programmaticScrollUntil.current) {
        pendingJumpFocus.current = null;
        closeAlphabetRef.current(false);
      }
      if (rememberPosition) {
        try {
          localStorage.setItem(scrollKey, String(element.scrollTop));
        } catch {
          // A blocked store must not stop shelf navigation.
        }
      }
      measure();
    };

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", measure, { passive: true, capture: true });
    window.addEventListener("resize", measure);
    return () => {
      if (rememberPosition) {
        try {
          localStorage.setItem(scrollKey, String(element.scrollTop));
        } catch {
          // A blocked store must not stop shelf navigation.
        }
      }
      observer.disconnect();
      element.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
      measureRef.current = () => {};
    };
  }, [rememberPosition, scrollKey]);

  useEffect(() => {
    const element = wall.current;
    if (!element) return;
    if (!rememberPosition) {
      try {
        localStorage.removeItem(scrollKey);
        localStorage.removeItem(focusKey);
      } catch {
        // The shelf still starts at the first tape when browser storage is unavailable.
      }
      element.scrollTop = 0;
      focusRecord.current = null;
      setFocus(0);
      restoredPosition.current = true;
      measureRef.current();
      return;
    }
    if (!view.width || !contentHeight || restoredPosition.current) return;
    try {
      const saved = Number(localStorage.getItem(scrollKey));
      if (Number.isFinite(saved) && saved > 0) {
        programmaticScrollUntil.current = performance.now() + 120;
        element.scrollTop = saved;
      }
    } catch {
      // Continue from the start when browser storage is unavailable.
    }
    restoredPosition.current = true;
    measureRef.current();
  }, [contentHeight, focusKey, rememberPosition, scrollKey, view.width]);

  useEffect(() => {
    if (!items.length || !rememberPosition) return;
    if (!focusRecord.current) {
      try {
        focusRecord.current = JSON.parse(localStorage.getItem(focusKey) ?? "null") as { id?: string; index: number } | null;
      } catch {
        focusRecord.current = null;
      }
    }
    const saved = focusRecord.current;
    if (!saved) return;
    if (saved.index >= items.length && saved.index < slotCount) return;
    const restored = restoreFocusIndex(items.map((entry) => entry.id), saved);
    if (restored !== focus) setFocus(restored);
    focusRecord.current = { id: items[restored]?.id, index: restored };
    try {
      localStorage.setItem(focusKey, JSON.stringify(focusRecord.current));
    } catch {
      // The shelf remains usable when browser storage is unavailable.
    }
  }, [focus, focusKey, indexById, items, rememberPosition, slotCount]);

  useLayoutEffect(() => {
    const index = pendingJumpFocus.current;
    if (index === null) return;
    const tape = wall.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    const placeholder = wall.current?.querySelector<HTMLElement>(`[data-placeholder-index="${index}"]`);
    (tape ?? placeholder)?.focus({ preventScroll: true });
    if (tape) pendingJumpFocus.current = null;
  }, [focus, items]);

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

  const ensureVisible = (index: number) => {
    const element = wall.current;
    const placement = placements[index];
    if (!element || !placement) return;
    const top = element.scrollTop;
    const bottom = top + element.clientHeight;
    const inset = 16;
    const rowTop = placement.y ?? 0;
    if (rowTop < top + inset) {
      programmaticScrollUntil.current = performance.now() + 120;
      element.scrollTop = Math.max(0, rowTop - inset);
    } else if (rowTop + tapeHeight > bottom - inset) {
      programmaticScrollUntil.current = performance.now() + 120;
      element.scrollTop = rowTop + tapeHeight - element.clientHeight + inset;
    }
  };

  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(items.length - 1, index));
    if (next === focus) return;
    ensureVisible(next);
    // The shelf never takes focus by itself: an arrow move asks for the tape and the effect
    // above hands it over once that tape is mounted. Mount, scroll and a change in what is
    // visible leave focus where the person put it.
    pendingJumpFocus.current = next;
    saveFocus(next);
  };

  const sendAt = async (index: number, target: ShelfItem, targetUri: string) => {
    if (sendingRef.current) return;
    const element = wall.current;
    const spine = element?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!element || !spine) return;
    sendingRef.current = true;
    setSending(target.id);
    ensureVisible(index);
    try {
      await flyToDeck(spine, openDeck, () => {
        onPlayItem?.(target);
        onPlay(targetUri);
      }, {
        title: target.name,
        artist: target.by,
        artworkUrl: target.image,
      });
    } finally {
      sendingRef.current = false;
      setSending(null);
    }
  };

  // A step up or down crosses a row, so it moves by how many tapes that row holds.
  const rowOfFocus = placements[focus]?.row ?? 0;
  const rowStep = Math.max(1, layout.rows[rowOfFocus]?.placed.length ?? Math.max(1, Math.floor(view.width / ITEM_PITCH)));
  const rowsInHeight = Math.max(1, Math.floor(view.height / Math.max(1, pitch)));
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (sendingRef.current || event.ctrlKey || event.altKey || event.metaKey) return;
    const spine = (event.target as Element).closest<HTMLElement>(".spine");
    if (event.key === "Escape") return setPulled(null);
    if (event.key === "Enter" && spine) {
      event.preventDefault();
      const index = Number(spine.dataset.index);
      const target = items[index];
      if (target) {
        if (pulled === target.id && !playOnPull) {
          if (target.uri) void sendAt(index, target, target.uri);
        } else {
          setPulled(target.id);
          if (playOnPull && target.uri) void sendAt(index, target, target.uri);
        }
      }
      return;
    }
    if (!spine) return;
    const steps: Record<string, () => number> = {
      ArrowLeft: () => focus - 1,
      ArrowRight: () => focus + 1,
      ArrowUp: () => focus - rowStep,
      ArrowDown: () => focus + rowStep,
      PageUp: () => focus - rowStep * rowsInHeight,
      PageDown: () => focus + rowStep * rowsInHeight,
      Home: () => 0,
      End: () => items.length - 1,
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    moveTo(steps[event.key]());
  };

  const current = match && match.id === item?.id ? match : null;
  const uri = item?.uri ?? current?.found?.uri;
  const send = () => {
    if (item && uri) void sendAt(pulledIndex, item, uri);
  };

  const startMomentum = (velocity: number) => {
    if (reducedMotion() || Math.abs(velocity) < 0.08) return;
    let last = performance.now();
    const step = (now: number) => {
      const element = wall.current;
      if (!element) return;
      const elapsed = Math.min(32, now - last);
      last = now;
      const max = element.scrollHeight - element.clientHeight;
      const next = Math.max(0, Math.min(max, element.scrollTop + velocity * elapsed));
      element.scrollTop = next;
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
    if (!element || element.scrollHeight <= element.clientHeight) return;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastAt: performance.now(),
      startScroll: element.scrollTop,
      velocity: 0,
      moved: false,
    };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const element = wall.current;
    if (!state || !element || state.pointerId !== event.pointerId) return;
    const delta = event.clientY - state.startY;
    if (!state.moved && Math.abs(delta) < 5) return;
    if (!state.moved) {
      state.moved = true;
      element.setPointerCapture(event.pointerId);
      element.classList.add("is-dragging");
    }
    const now = performance.now();
    const elapsed = Math.max(1, now - state.lastAt);
    state.velocity = Math.max(-2.5, Math.min(2.5, -(event.clientY - state.lastY) / elapsed));
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    state.lastAt = now;
    event.preventDefault();
    const max = element.scrollHeight - element.clientHeight;
    element.scrollTop = Math.max(0, Math.min(max, state.startScroll - delta));
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const element = wall.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    element?.classList.remove("is-dragging");
    if (state.moved) {
      closeAlphabetRef.current(false);
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 250);
      startMomentum(state.velocity);
    }
  };

  const still = reducedMotion();
  const renderIndices = new Set<number>();
  const dataIndices = new Set<number>();
  const mountedRows = visibleRows(layout.rows, pitch, view.scrollTop - pitch * 2, view.scrollTop + view.height + pitch * 2);
  for (const row of mountedRows) {
    for (const spot of row.placed) {
      renderIndices.add(spot.index);
      dataIndices.add(spot.index);
    }
  }
  for (const index of [focus, pulledIndex, jumpTarget]) {
    if (index !== null && index >= 0 && index < slotCount) renderIndices.add(index);
    if (index !== null && index >= 0 && index < items.length) dataIndices.add(index);
  }
  const settleItems = settling && !alphabetOpen && jumpTarget === null;
  const firstVisibleItem = items[visible.start];
  const lastVisibleIndex = Math.min(items.length - 1, visible.end - 1);
  const lastVisibleItem = lastVisibleIndex >= visible.start ? items[lastVisibleIndex] : undefined;
  const landingLabel = firstVisibleItem && lastVisibleItem
    ? firstVisibleItem.id === lastVisibleItem.id
      ? "Visible tape"
      : "Visible range"
    : "Visible range";
  const landingFirst = firstVisibleItem?.name ?? "Loading visible tapes…";
  const landingLast = lastVisibleItem?.name ?? "";
  const backdropWidth = Math.max(view.width, 1);
  const scanDescription = letterIndexMessage ?? (letterIndexStatus === "loading"
    ? "Loading saved-album index… Per-letter counts appear when indexing is complete."
    : letterIndexStatus === "indexing"
      ? `Indexing saved albums: ${items.length}${totalItems !== undefined ? ` of ${totalItems}` : ""}. Per-letter counts appear when indexing is complete.`
      : letterIndexStatus === "partial"
        ? "Index is partial. Per-letter counts are hidden until indexing completes."
        : "Index complete. Counts show saved albums per letter.");
  const accessibleIndexStatus = alphabetMessage || letterIndexMessage || (letterIndexStatus === "loading"
    ? "Loading the saved-album letter index. Per-letter counts will appear when indexing is complete."
    : letterIndexStatus === "indexing"
      ? "The saved-album letter index is still indexing. Per-letter counts will appear when indexing is complete."
      : letterIndexStatus === "partial"
        ? "The saved-album letter index is partial. Per-letter counts are hidden until indexing completes."
        : "The saved-album letter index is complete. Counts show saved albums per letter.");

  return (
    <div className="shelf" onKeyDown={onKeyDown}>
      {letterRail && <div
        className={`alphabet-dock${alphabetOpen ? " is-open" : ""}`}
        ref={alphabetRoot}
      >
        <button
          type="button"
          className="key small alphabet-toggle"
          aria-expanded={alphabetOpen}
          aria-controls="saved-album-letter-strip"
          onPointerDown={() => {
            pointerFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onClick={() => alphabetOpenRef.current ? closeAlphabet() : openAlphabet()}
        >
          A–Z
        </button>
        {alphabetOpen && (
          <div className="alphabet-panel">
            <div className="alphabet-strip" id="saved-album-letter-strip" role="toolbar" aria-label="Jump to saved albums by letter">
              {SHELF_LETTERS.map((letter) => {
                const availability = letterAvailability(letterIndex, letterIndexStatus, letter);
                const count = letterIndex[letter]?.count ?? 0;
                const countLabel = availability === "empty"
                  ? "0"
                  : letterIndexStatus === "complete"
                    ? String(count)
                    : "";
                const description = availability === "empty"
                  ? `No saved albums start with ${letter}.`
                  : availability === "unknown"
                    ? `${letter}, not indexed yet.`
                    : letterIndexStatus === "complete"
                      ? `${letter}, ${count} saved albums.`
                      : `${letter} is indexed. Its count is hidden until indexing completes.`;
                return (
                  <button
                    key={letter}
                    type="button"
                    className={`alphabet-letter is-${availability}${activeLetter === letter ? " is-current" : ""}${letterStepping && activeLetter === letter ? " is-held" : ""}`}
                    data-letter={letter}
                    aria-label={description}
                    aria-pressed={activeLetter === letter}
                    disabled={availability === "empty"}
                    onFocus={() => setCurrentLetter(letter)}
                    onClick={() => beginLetterQuery(letter, true)}
                  >
                    <span>{letter}</span>
                    <small>{countLabel}</small>
                  </button>
                );
              })}
            </div>
            <div className="alphabet-feedback">
              <span className="sr-only" role="status" aria-live="polite">{accessibleIndexStatus}</span>
              <span className={alphabetMessage ? "alphabet-message is-flash" : "alphabet-message"}>
                {alphabetMessage || scanDescription}
              </span>
              {landingChip && (
                <span className="jump-range" role="status">
                  <span className="jump-range-label">{landingLabel}</span>
                  <span className="jump-range-name">{landingFirst}</span>
                  {lastVisibleItem && firstVisibleItem?.id !== lastVisibleItem.id && (
                    <>
                      <span className="jump-range-separator" aria-hidden="true">→</span>
                      <span className="jump-range-name">{landingLast}</span>
                    </>
                  )}
                </span>
              )}
              {letterIndexStatus === "partial" && canResumeLetterIndex && resumeLetterIndex && (
                <button type="button" className="text small alphabet-resume" onClick={resumeLetterIndex}>Resume index</button>
              )}
            </div>
          </div>
        )}
      </div>}
      <div
        className="wall"
        ref={wall}
        role="group"
        aria-label={label}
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
        <div className="wall-content" style={{ width: backdropWidth, height: contentHeight }}>
          <div className="rack-backdrop" style={{ width: backdropWidth }} aria-hidden="true">
            <div className="shelf-back" />
          </div>
          {mountedRows.map((row) => (
            <div
              key={`plank-${row.index}`}
              className="plank wood rack-plank"
              style={{ top: row.y + tapeHeight }}
              aria-hidden="true"
            />
          ))}
          {[...renderIndices]
            .sort((a, b) => a - b)
            .map((index) => {
              const placement = placements[index];
              const tape = items[index];
              if (!placement) return null;
              const center = (placement.y ?? 0) + tapeHeight / 2 - (view.scrollTop + view.height / 2);
              const near = view.height ? Math.max(0, 1 - Math.abs(center) / (view.height / 2)) : 0;
              const far = view.height ? Math.min(1, Math.abs(center / view.height) * 2) : 0;
              const style = {
                left: placement.x,
                top: placement.y ?? 0,
                height: tapeHeight,
                width: placement.width,
                "--near": 1 + (still ? 0 : near * 0.02),
                "--far": far,
                "--depth": `${placement.depth}px`,
                "--tilt": `${placement.tilt}deg`,
                animationDelay: `${Math.min(index, 30) * 16}ms`,
                zIndex: 10 - placement.depth,
              } as React.CSSProperties;

              if (!tape || !dataIndices.has(index)) {
                const focusedPlaceholder = focus === index;
                return (
                  <div
                    key={`slot-${index}`}
                    className={`shelf-slot shelf-placeholder${settleItems ? " settle" : ""}${focusedPlaceholder ? " is-focus-target" : ""}`}
                    style={style}
                    data-placeholder-index={index}
                    role={focusedPlaceholder ? "status" : undefined}
                    aria-label={focusedPlaceholder ? `Saved album ${index + 1} is loading.` : undefined}
                    aria-hidden={focusedPlaceholder ? undefined : true}
                    tabIndex={focusedPlaceholder ? -1 : undefined}
                  >
                    <div className="tape-skeleton" style={{ animationDelay: `${(index % 8) * 7}ms` }}>
                      <span className="skeleton-label" />
                      <span className="skeleton-reels"><i /><i /></span>
                    </div>
                  </div>
                );
              }

              const out = tape.id === pulled;
              const settled = settleItems && !alphabetOpen;
              const second = tape.subtitle ?? tape.by;
              return (
                <div
                  key={`slot-${index}`}
                  className={`shelf-slot${out ? " is-pulled" : ""}${settled ? " settle" : ""}${jumpTarget === index ? " is-jump-target" : ""}`}
                  style={style}
                >
                  <button
                    type="button"
                    className={`spine${jumpTarget === index ? " is-jump-target" : ""}`}
                    data-index={index}
                    disabled={sending !== null}
                    tabIndex={index === Math.min(focus, items.length - 1) ? 0 : -1}
                    aria-pressed={out}
                    aria-label={second ? `${tape.name}, ${second}` : tape.name}
                    onFocus={() => saveFocus(index)}
                    onClick={(event) => {
                      if (out && event.detail === 0) send();
                      else {
                        setPulled(out ? null : tape.id);
                        if (!out && playOnPull && tape.uri) void sendAt(index, tape, tape.uri);
                      }
                    }}
                  >
                    <span
                      className={`tape-face${tape.face === "paper" ? " is-paper" : ""}${tape.source === "local" ? " is-local" : ""}`}
                    >
                      <SpineArt
                        url={tape.face === "paper" || tape.face === "blank" ? undefined : (tape.spineImage ?? tape.image)}
                        title={tape.name}
                        artist={second}
                        intensity={labelIntensity}
                        face={tape.face}
                        source={tape.source}
                        side={tape.side}
                        written={tape.written}
                      />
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
            {(item.subtitle ?? item.by) && <p dir="auto">{item.subtitle ?? item.by}</p>}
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
