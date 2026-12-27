/**
 * Where a tape's spine comes from, in order:
 *  1. "strip": a standalone scan of the printed spine,
 *  2. "wrap-edge": the spine cut from the left edge of a back-inlay scan,
 *  3. "generated": the design in spine-art.ts, made from the cover.
 *
 * The archive does not say which shape an image is, so it is inferred from the
 * image's proportions and types. Anything that does not clearly fit is skipped,
 * because a generated spine is better than a slice of somebody's back cover.
 */
import { findCoverArtSpine, type SpineCandidate } from "./native";
import type { Palette } from "./palette";
import { generatedSpineSvg, type SpineSide } from "./spine-art";

export type SpineShape = "strip" | "wrap-edge";
export type SpineImage = { url: string; shape: SpineShape; width: number; height: number };
export type Size = { width: number; height: number };

export type SpineAlbum = { id: string; name: string; by: string };
export type SpineResolution =
  | { kind: "found"; image: SpineImage }
  | { kind: "miss" }
  | { kind: "error" };

export const UNAVAILABLE_NOTICE =
  "Spine artwork is unavailable right now. This spine is made from the cover.";

/** Long side over short side. A CD spine is about 18 to 1, a cassette's about 8. */
const STRIP_RATIO = { min: 6, max: 30 };
/**
 * Width over height of a CD back inlay with both spines (150 by 118 mm, 1.27). A
 * scan trimmed to the back panel alone is about 1.17 and has no spine to cut.

 */
const WRAP_RATIO = { min: 1.22, max: 1.34 };
/** One spine's share of the inlay's width: 6.5 of 150 mm. */
const EDGE_SHARE = 6.5 / 150;

export function classifySpine(types: string[], { width, height }: Size): SpineShape | null {
  if (!(width > 0 && height > 0)) return null;
  const spine = types.includes("spine");
  const long = Math.max(width, height) / Math.min(width, height);
  // A Back image is never a strip on its own.
  if (spine && long >= STRIP_RATIO.min && long <= STRIP_RATIO.max) return "strip";
  const across = width / height;
  const wrap = spine || types.includes("back");
  return wrap && across >= WRAP_RATIO.min && across <= WRAP_RATIO.max ? "wrap-edge" : null;
}

/**
 * The first standalone strip, else the first wrap. Returns null when nothing
 * fits, and throws when an unread image might have fitted.
 */
async function chooseSpine(
  candidates: SpineCandidate[],
  measure: (url: string) => Promise<Size>,
): Promise<SpineImage | null> {
  let wrap: SpineImage | null = null;
  let unread = false;
  for (const { url, types } of candidates) {
    let size: Size;
    try {
      size = await measure(url);
    } catch {
      unread = true;

      continue;
    }
    const shape = classifySpine(types, size);
    if (shape === "strip") return { url, shape, ...size };
    if (shape && !wrap) wrap = { url, shape, ...size };
  }
  if (!wrap && unread) throw new Error("A spine image could not be loaded.");
  return wrap;
}

const IMAGE_TIMEOUT_MS = 15_000;

/** Read an image's size. No pixels are read, so the host needs no CORS headers. */
const measureImage = (url: string): Promise<Size> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    const timer = window.setTimeout(() => reject(new Error("Image timed out.")), IMAGE_TIMEOUT_MS);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("Image did not load."));
    };
    image.src = url;
  });

type StoredResolution = {
  version: 2;
  kind: SpineResolution["kind"];
  image?: SpineImage;

  /** How long an error is kept, when a service asked for longer than usual. */
  holdMs?: number;
  checkedAt: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type SpineResolverOptions = {
  lookup?: (album: SpineAlbum) => Promise<SpineCandidate[]>;
  measure?: (url: string) => Promise<Size>;
  storage?: StorageLike | null;
  now?: () => number;
  wait?: (milliseconds: number) => Promise<void>;
  minimumIntervalMs?: number;
  errorCacheMs?: number;
};

// v1 held a bare URL with no shape, so those entries are looked up again.
const STORAGE_PREFIX = "cassette.spine.v2:";
const MINIMUM_INTERVAL_MS = 1_100;
const ERROR_CACHE_MS = 5 * 60_000;

const browserStorage = (): StorageLike | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

const defaultWait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, milliseconds));


const cacheKey = (album: SpineAlbum): string => `${STORAGE_PREFIX}${encodeURIComponent(album.id)}`;

const resultOf = (stored: StoredResolution): SpineResolution => {
  if (stored.kind === "found" && stored.image) return { kind: "found", image: stored.image };
  return stored.kind === "error" ? { kind: "error" } : { kind: "miss" };
};

const isStoredResolution = (value: unknown): value is StoredResolution => {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<StoredResolution>;
  return (
    item.version === 2 &&
    (item.kind === "found" || item.kind === "miss" || item.kind === "error") &&
    typeof item.checkedAt === "number" &&
    (item.kind !== "found" || typeof item.image?.url === "string")
  );
};

const retryAfterOf = (error: unknown): number | undefined => {
  const wait = (error as { retryAfterMs?: unknown } | null)?.retryAfterMs;
  return typeof wait === "number" && wait > 0 ? wait : undefined;
};

/**
 * Caches positive and negative results per album. Calls are serialized and spaced
 * so one caller cannot accidentally exceed MusicBrainz's per-client request rate.
 * The retries for a 429 or 5xx happen natively; once they are spent, nothing is
 * looked up until the wait the service asked for has passed.
 */
export function createSpineResolver(options: SpineResolverOptions = {}) {
  const lookup = options.lookup ?? ((album: SpineAlbum) => findCoverArtSpine(album.name, album.by));
  const measure = options.measure ?? measureImage;

  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? defaultWait;
  const minimumIntervalMs = options.minimumIntervalMs ?? MINIMUM_INTERVAL_MS;
  const errorCacheMs = options.errorCacheMs ?? ERROR_CACHE_MS;
  const memory = new Map<string, StoredResolution>();
  const inflight = new Map<string, Promise<SpineResolution>>();
  let queue: Promise<void> = Promise.resolve();
  let nextAllowedAt = 0;
  let pausedUntil = 0;

  const expired = (stored: StoredResolution) =>
    stored.kind === "error" && now() - stored.checkedAt >= Math.max(errorCacheMs, stored.holdMs ?? 0);

  const read = (key: string): StoredResolution | undefined => {
    const memoryEntry = memory.get(key);
    if (memoryEntry) {
      if (!expired(memoryEntry)) return memoryEntry;
      memory.delete(key);
    }
    try {
      const raw = storage?.getItem(key);
      if (!raw) return undefined;
      const parsed: unknown = JSON.parse(raw);
      if (!isStoredResolution(parsed) || expired(parsed)) {
        storage?.removeItem(key);
        return undefined;
      }
      memory.set(key, parsed);
      return parsed;
    } catch {
      return undefined;

    }
  };

  const write = (key: string, stored: StoredResolution) => {
    memory.set(key, stored);
    try {
      storage?.setItem(key, JSON.stringify(stored));
    } catch {
      // The in-memory entry still prevents repeated lookups if browser storage is full.
    }
  };

  const enqueue = <T,>(work: () => Promise<T>): Promise<T> => {
    const operation = queue.then(work);
    queue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  };

  const spaced = async () => {
    const startsAt = Math.max(now(), nextAllowedAt);
    const delay = startsAt - now();
    if (delay > 0) await wait(delay);
    nextAllowedAt = Math.max(now(), startsAt) + minimumIntervalMs;
  };

  const fetchSpine = async (key: string, album: SpineAlbum): Promise<SpineResolution> => {
    // Not cached: this album was never asked about, so it is free to try later.
    if (now() < pausedUntil) return { kind: "error" };
    let stored: StoredResolution;

    try {
      await spaced();
      const image = await chooseSpine(await lookup(album), measure);
      stored = image
        ? { version: 2, kind: "found", image, checkedAt: now() }
        : { version: 2, kind: "miss", checkedAt: now() };
    } catch (error) {
      const holdMs = retryAfterOf(error);
      if (holdMs) pausedUntil = now() + holdMs;
      stored = { version: 2, kind: "error", holdMs, checkedAt: now() };
    }
    write(key, stored);
    return resultOf(stored);
  };

  /** Never rejects. A failure resolves to "error", which still draws a spine. */
  const resolve = (album: SpineAlbum): Promise<SpineResolution> => {
    const key = cacheKey(album);
    const cached = read(key);
    if (cached) return Promise.resolve(resultOf(cached));
    const pending = inflight.get(key);
    if (pending) return pending;

    const operation = enqueue(() => fetchSpine(key, album)).catch(
      (): SpineResolution => ({ kind: "error" }),
    );
    inflight.set(key, operation);
    void operation.then(() => {
      if (inflight.get(key) === operation) inflight.delete(key);
    });
    return operation;
  };


  return { resolve };
}

export const spineResolver = createSpineResolver();

export type SpineView = {
  /** Inline this markup. An SVG used as an `<img>` source cannot load its images. */
  svg: string;
  shape: SpineShape | "generated";
  /** Show this beside the tape when set. */
  notice?: string;
};

const attribute = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** A real spine inside the 44 by 200 artwork area, upright and not stretched. */
function realSpineSvg(image: SpineImage, ground: string): string {
  const { url, shape, width, height } = image;
  const sideways = shape === "strip" && width > height;
  // The part of the upright scan to show, in image pixels.
  const boxWidth = shape === "wrap-edge" ? width * EDGE_SHARE : sideways ? height : width;
  const boxHeight = sideways ? width : height;
  // The inner viewport takes the crop's own proportions. A wider one would show
  // whatever lies beside the crop, which on a wrap is the back cover.
  const scale = Math.min(44 / boxWidth, 200 / boxHeight);
  const fit = { width: boxWidth * scale, height: boxHeight * scale };
  const turn = sideways ? ` transform="translate(${height} 0) rotate(90)"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="200" viewBox="0 0 44 200"><rect width="44" height="200" fill="${ground}"/><svg x="${(44 - fit.width) / 2}" y="${(200 - fit.height) / 2}" width="${fit.width}" height="${fit.height}" viewBox="0 0 ${boxWidth} ${boxHeight}" overflow="hidden"><image width="${width}" height="${height}" href="${attribute(url)}"${turn}/></svg></svg>`;
}


/**
 * What to draw for a tape. There is always a spine: while the lookup is pending,
 * after a miss and after a failure it is the generated one.
 */
export function spineView(
  resolution: SpineResolution | undefined,
  coverUrl: string | undefined,
  title: string,
  artist: string,
  palette?: Palette,
  side?: SpineSide,
): SpineView {
  if (resolution?.kind === "found") {
    const { image } = resolution;
    return { svg: realSpineSvg(image, palette?.accentDeep ?? "#111111"), shape: image.shape };
  }
  return {
    svg: generatedSpineSvg(coverUrl, title, artist, side, palette),
    shape: "generated",
    ...(resolution?.kind === "error" ? { notice: UNAVAILABLE_NOTICE } : {}),
  };
}
