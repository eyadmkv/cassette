import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flyToDeck } from "./lib/flight";
import { packRows, restoreFocusIndex, visibleRange } from "./lib/wall";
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

export type ShelfItem = { id: string; name: string; by: string; image?: string; spineImage?: string; uri?: string };
export type Match = { uri: string; name: string };

const CASE_TOP = 56;
const PLANK_FOOT = 72;
const ITEM_PITCH = 160;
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
  const programmaticScrollTarget = useRef<number | null>(null);
  const programmaticScrollTimer = useRef<number | null>(null);
  const closeAlphabetRef = useRef<(restoreBeforeJump?: boolean) => void>(() => {});
  const openAlphabetRef = useRef<() => void>(() => {});
  const beginLetterQueryRef = useRef<(key: string, fresh?: boolean) => void>(() => {});
  const stepLetterRef = useRef<(direction: -1 | 1) => void>(() => {});
  const [alphabetOpen, setAlphabetOpen] = useState(false);
  const [alphabetDockTop, setAlphabetDockTop] = useState(0);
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

  const markProgrammaticJumpScroll = (element: HTMLDivElement, left: number) => {
    const target = Math.max(0, Math.min(element.scrollWidth - element.clientWidth, left));
    programmaticScrollUntil.current = performance.now() + 120;
    programmaticScrollTarget.current = target;
    if (programmaticScrollTimer.current !== null) window.clearTimeout(programmaticScrollTimer.current);
    programmaticScrollTimer.current = window.setTimeout(() => {
      programmaticScrollTarget.current = null;
      programmaticScrollTimer.current = null;
    }, 1000);
    element.scrollLeft = target;
  };

  useEffect(() => {
    findRef.current = find;
  });

  const indexById = useMemo(() => new Map(items.map((entry, index) => [entry.id, index])), [items]);
  const layoutIds = useMemo(() => Array.from({ length: slotCount }, (_, index) => `shelf-slot-${index}`), [slotCount]);
  const placements = useMemo(() => {
    if (!slotCount) return [];
    const width = Math.max(view.width, slotCount * ITEM_PITCH + 24);
    return packRows(layoutIds, width)[0] ?? [];
  }, [layoutIds, slotCount, view.width]);
  const lastPlacement = placements[placements.length - 1];
  const contentWidth = Math.max(view.width, lastPlacement ? lastPlacement.x + lastPlacement.width + 12 : 1);
  const pulledIndex = pulled ? (indexById.get(pulled) ?? -1) : -1;
  const item = pulledIndex < 0 ? undefined : items[pulledIndex];
  const tapeHeight = Math.max(288, Math.min(560, view.height - view.documentTop - CASE_TOP - PLANK_FOOT));
  const rowHeight = tapeHeight + CASE_TOP + PLANK_FOOT;
  const visible = visibleRange(placements, view.scrollLeft, view.scrollLeft + view.width);
  const renderWindow = visibleRange(
    placements,
    Math.max(0, view.scrollLeft - view.width * 3),
    view.scrollLeft + view.width * 4,
  );
  const dataWindow = visibleRange(
    placements,
    Math.max(0, view.scrollLeft - view.width),
    view.scrollLeft + view.width * 2,
  );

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
    setAlphabetDockTop(Math.max(0, alphabetRoot.current?.getBoundingClientRect().top ?? 0));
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
    // The index may be reserved before its item has loaded; the slot remains jumpable.
    const target = items[index];
    if (!element || !placement) {
      showAlphabetMessage(`Still indexing “${query}”.`);
      return false;
    }
    const maxScroll = Math.max(0, element.scrollWidth - element.clientWidth);
    const nextLeft = Math.max(0, Math.min(maxScroll, placement.x - 20));
    markProgrammaticJumpScroll(element, nextLeft);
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
      const expectedJumpLeft = programmaticScrollTarget.current;
      const isJumpScroll = expectedJumpLeft !== null && Math.abs(element.scrollLeft - expectedJumpLeft) < 1;
      if (expectedJumpLeft !== null) {
        programmaticScrollTarget.current = null;
        if (programmaticScrollTimer.current !== null) window.clearTimeout(programmaticScrollTimer.current);
        programmaticScrollTimer.current = null;
      }
      if (!isJumpScroll && performance.now() > programmaticScrollUntil.current) {
        pendingJumpFocus.current = null;
        closeAlphabetRef.current(false);
      }
      if (rememberPosition) {
        try {
          localStorage.setItem(scrollKey, String(element.scrollLeft));
        } catch {
          // A blocked store must not stop shelf navigation.
        }
      }
      measure();
    };
    const onWheel = (event: WheelEvent) => {
      if (element.scrollWidth <= element.clientWidth) return;
      programmaticScrollTarget.current = null;
      if (programmaticScrollTimer.current !== null) window.clearTimeout(programmaticScrollTimer.current);
      programmaticScrollTimer.current = null;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
        pendingJumpFocus.current = null;
        closeAlphabetRef.current(false);
        return;
      }
      event.preventDefault();
      pendingJumpFocus.current = null;
      closeAlphabetRef.current(false);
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
      if (rememberPosition) {
        try {
          localStorage.setItem(scrollKey, String(element.scrollLeft));
        } catch {
          // A blocked store must not stop shelf navigation.
        }
      }
      observer.disconnect();
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
      if (programmaticScrollTimer.current !== null) window.clearTimeout(programmaticScrollTimer.current);
      programmaticScrollTimer.current = null;
      programmaticScrollTarget.current = null;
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
      element.scrollLeft = 0;
      focusRecord.current = null;
      setFocus(0);
      restoredPosition.current = true;
      measureRef.current();
      return;
    }
    if (!view.width || !contentWidth || restoredPosition.current) return;
    try {
      const saved = Number(localStorage.getItem(scrollKey));
      if (Number.isFinite(saved) && saved > 0) {
        programmaticScrollUntil.current = performance.now() + 120;
        element.scrollLeft = saved;
      }
    } catch {
      // Continue from the start when browser storage is unavailable.
    }
    restoredPosition.current = true;
    measureRef.current();
  }, [contentWidth, focusKey, rememberPosition, scrollKey, view.width]);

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
  }, [focus, items, jumpTarget, view.scrollLeft]);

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
    if (placement.x < left + inset) {
      programmaticScrollUntil.current = performance.now() + 120;
      element.scrollLeft = Math.max(0, placement.x - inset);
    } else if (placement.x + placement.width > right - inset) {
      programmaticScrollUntil.current = performance.now() + 120;
      element.scrollLeft = placement.x + placement.width - element.clientWidth + inset;
    }
  };

  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(items.length - 1, index));
    if (next === focus) return;
    ensureVisible(next);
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

  const itemPage = Math.max(1, Math.floor(view.width / ITEM_PITCH));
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
      closeAlphabetRef.current(false);
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 250);
      startMomentum(state.velocity);
    }
  };

  const still = reducedMotion();
  const renderIndices = new Set<number>();
  const dataIndices = new Set<number>();
  for (let index = renderWindow.start; index < renderWindow.end; index += 1) renderIndices.add(index);
  for (let index = dataWindow.start; index < dataWindow.end; index += 1) dataIndices.add(index);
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
      <div
        className={`alphabet-dock${alphabetOpen ? " is-open" : ""}`}
        ref={alphabetRoot}
        style={{ "--alphabet-dock-top": `${alphabetDockTop}px` } as React.CSSProperties}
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
      </div>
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
          {[...renderIndices]
            .sort((a, b) => a - b)
            .map((index) => {
              const placement = placements[index];
              const tape = items[index];
              if (!placement) return null;
              const center = placement.x + placement.width / 2 - view.scrollLeft;
              const near = view.width ? Math.max(0, 1 - Math.abs(center - view.width / 2) / (view.width / 2)) : 0;
              const far = view.width ? Math.min(1, Math.abs(center / view.width - 0.5) * 2) : 0;
              const style = {
                left: placement.x,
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
                    aria-label={tape.by ? `${tape.name}, ${tape.by}` : tape.name}
                    onFocus={() => saveFocus(index)}
                    onClick={(event) => {
                      if (out && event.detail === 0) send();
                      else {
                        setPulled(out ? null : tape.id);
                        if (!out && playOnPull && tape.uri) void sendAt(index, tape, tape.uri);
                      }
                    }}
                  >
                    <span className="tape-face">
                      <SpineArt url={tape.spineImage ?? tape.image} title={tape.name} artist={tape.by} intensity={labelIntensity} />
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
