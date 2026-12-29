import {
  DEFAULT_PALETTE,
  hslToHex,
  hexToRgb,
  paletteFromSamples,
  rgbToHsl,
  type Palette,
  type Rgb,
} from "./palette";

const SPINE_WIDTH = 44;
const SPINE_HEIGHT = 200;
const COVER_HEIGHT = 120;
const LABEL_TOP = 120;
const LABEL_HEIGHT = 80;
const TITLE_REGION = 64;
const TITLE_COLUMN_GAP = 7;
export type SpineSide = "A" | "B";

const xmlText = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const xmlAttribute = (value: string): string =>
  xmlText(value).replace(/"/g, "&quot;").replace(/'/g, "&apos;");

function wrapSpineTitle(title: string, maxChars = 13): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return ["Untitled"];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if (line.length + word.length + 1 <= maxChars) line += ` ${word}`;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

/** The cover crop stays on the upper 60%; the lower label is our own printed J-card. */
export function generatedSpineSvg(
  coverUrl: string | undefined,
  title: string,
  artist: string,
  side: SpineSide = "A",
  palette: Palette = DEFAULT_PALETTE,
): string {
  const [hue, saturation] = rgbToHsl(hexToRgb(palette.accentDeep));
  const bottomShade = hslToHex(hue, saturation, 0.12);
  const background = coverUrl
    ? `<image x="0" y="0" width="${SPINE_WIDTH}" height="${COVER_HEIGHT}" preserveAspectRatio="xMidYMid slice" href="${xmlAttribute(coverUrl)}"/>`
    : `<rect width="${SPINE_WIDTH}" height="${COVER_HEIGHT}" fill="${palette.accentDeep}"/>`;
  const scrims = coverUrl
    ? `<defs><linearGradient id="spine-top-scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.accentDeep}" stop-opacity=".92"/><stop offset="1" stop-color="${palette.accentDeep}" stop-opacity="0"/></linearGradient><linearGradient id="spine-bottom-scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bottomShade}" stop-opacity="0"/><stop offset="1" stop-color="${bottomShade}" stop-opacity=".97"/></linearGradient></defs><rect width="${SPINE_WIDTH}" height="54" fill="url(#spine-top-scrim)"/><rect y="68" width="${SPINE_WIDTH}" height="52" fill="url(#spine-bottom-scrim)"/>`
    : "";

  const safeTitle = title.trim() || "Untitled";
  const safeArtist = artist.trim();
  const artistLength = Math.max(1, Array.from(safeArtist).length);
  const artistFont = Math.min(4.2, 52 / (artistLength * 0.62));
  const artistText = safeArtist
    ? `<text x="10" y="156" transform="rotate(-90 10 156)" text-anchor="middle" dominant-baseline="central" font-family="Archivo,Segoe UI,sans-serif" font-size="${artistFont.toFixed(2)}" font-weight="600" font-variant="small-caps" letter-spacing=".3" fill="${palette.spineInk}">${xmlText(safeArtist)}</text>`
    : "";
  const lines = wrapSpineTitle(safeTitle);
  const titleText = lines.map((line, index) => {
    const length = Array.from(line).length;
    const fontSize = Math.min(8, TITLE_REGION / (length * 0.58));
    const textLength = Math.min(TITLE_REGION, Math.max(24, length * fontSize * 0.58));
    const x = 29 + (index - (lines.length - 1) / 2) * TITLE_COLUMN_GAP;
    return `<text x="${x.toFixed(1)}" y="156" transform="rotate(-90 ${x.toFixed(1)} 156)" text-anchor="middle" dominant-baseline="central" font-family="Archivo,Segoe UI,sans-serif" font-size="${fontSize.toFixed(2)}" font-weight="800" letter-spacing=".1" fill="${palette.spineInk}" textLength="${textLength.toFixed(1)}" lengthAdjust="spacingAndGlyphs">${xmlText(line)}</text>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SPINE_WIDTH}" height="${SPINE_HEIGHT}" viewBox="0 0 ${SPINE_WIDTH} ${SPINE_HEIGHT}">${background}${scrims}<rect y="${LABEL_TOP}" width="${SPINE_WIDTH}" height="${LABEL_HEIGHT}" fill="${palette.spineSurface}"/>${artistText}${titleText}<text x="22" y="194" text-anchor="middle" font-family="Archivo,Segoe UI,sans-serif" font-size="3.1" font-weight="600" letter-spacing=".42" fill="${palette.spineInk}">SIDE ${side}</text></svg>`;
}

export function generatedSpineDataUri(
  coverUrl: string | undefined,
  title: string,
  artist: string,
  side: SpineSide = "A",
  palette: Palette = DEFAULT_PALETTE,
): string {
  return `data:image/svg+xml,${encodeURIComponent(generatedSpineSvg(coverUrl, title, artist, side, palette))}`;
}

/**
 * The palettes already read, by cover URL, oldest first.
 *
 * A palette is a handful of colours, not a bitmap, so the bound is a count rather than bytes. The
 * point is that a cover decoded for its colours is not decoded again: scrolling a shelf and
 * coming back, or the same cover appearing in the crate and on the wall, samples it once.
 */
const palettes = new Map<string, Palette | null>();
/** Reads in flight, so two tapes wearing the same cover share one decode instead of racing. */
const loading = new Map<string, Promise<Palette | null>>();

/** How many covers to remember. Each entry is a few colours, so this stays small. */
export const PALETTE_CACHE_LIMIT = 200;

/** The palette remembered for a cover, or undefined when it has never been read. */
export function rememberedPalette(imageUrl: string): Palette | null | undefined {
  if (!palettes.has(imageUrl)) return undefined;
  const palette = palettes.get(imageUrl) ?? null;
  // Reading it again makes it the newest, so a cover still on screen is not the next one evicted.
  palettes.delete(imageUrl);
  palettes.set(imageUrl, palette);
  return palette;
}

/** Remember a cover's palette, dropping the oldest covers once the cache is full. */
export function rememberPalette(imageUrl: string, palette: Palette | null): void {
  palettes.delete(imageUrl);
  palettes.set(imageUrl, palette);
  while (palettes.size > PALETTE_CACHE_LIMIT) {
    const oldest = palettes.keys().next();
    if (oldest.done) break;
    palettes.delete(oldest.value);
  }
}

/** Forget every remembered palette, and every read in flight. */
export function forgetPalettes(): void {
  palettes.clear();
  loading.clear();
}

/**
 * Sample the cover through a CORS-enabled image, then use the existing palette logic.
 *
 * A cover already sampled comes back from the cache without touching the network or the canvas.
 * A caller that goes away stops waiting, but the shared read carries on: the cover is already
 * with the browser, and the palette is what the next mount of the same tape wants.
 */
export function sampleCoverPalette(
  imageUrl: string | undefined,
  signal?: AbortSignal,
): Promise<Palette | null> {
  if (!imageUrl || signal?.aborted) return Promise.resolve(null);
  const remembered = rememberedPalette(imageUrl);
  if (remembered !== undefined) return Promise.resolve(remembered);
  if (typeof window === "undefined") return Promise.resolve(null);
  const pending = loading.get(imageUrl) ?? readCoverPalette(imageUrl);
  loading.set(imageUrl, pending);
  if (!signal) return pending;
  return new Promise((resolve) => {
    const onAbort = () => resolve(null);
    signal.addEventListener("abort", onAbort, { once: true });
    void pending.then((palette) => {
      signal.removeEventListener("abort", onAbort);
      resolve(palette);
    });
  });
}

/** The image element already on screen showing this cover, if there is one. */
function mountedCover(imageUrl: string): HTMLImageElement | null {
  if (typeof document === "undefined" || !document.images) return null;
  for (const image of Array.from(document.images)) {
    if ((image.currentSrc || image.src) !== imageUrl) continue;
    // A cross-origin cover drawn without CORS taints the canvas, so only a CORS one can be read.
    if (image.crossOrigin !== "anonymous" && !sameOrigin(imageUrl)) continue;
    return image;
  }
  return null;
}

const sameOrigin = (url: string): boolean => {
  if (typeof location === "undefined") return false;
  try {
    return new URL(url).origin === location.origin;
  } catch {
    return false;
  }
};

/** Draw a cover into the 32x32 sampling canvas. `undefined` means this cover could not be read. */
function paletteFromImage(source: CanvasImageSource): Palette | null | undefined {
  try {
    const side = 32;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return undefined;
    context.drawImage(source, 0, 0, side, side);
    const pixels = context.getImageData(0, 0, side, side).data;
    const samples: Rgb[] = [];
    for (let index = 0; index < pixels.length; index += 16) {
      if (pixels[index + 3] >= 128) samples.push([pixels[index], pixels[index + 1], pixels[index + 2]]);
    }
    return samples.length ? paletteFromSamples(samples) : null;
  } catch {
    // A tainted canvas throws here, which is the cue to read the cover ourselves.
    return undefined;
  }
}

/** Sample the element already on screen, waiting for it if it is still loading. */
function sampleMounted(image: HTMLImageElement): Promise<Palette | null | undefined> {
  const drawn = () =>
    image.complete && image.naturalWidth > 0 ? paletteFromImage(image) : undefined;
  if (image.complete) return Promise.resolve(drawn());
  return new Promise((resolve) => {
    const done = () => {
      image.removeEventListener("load", done);
      image.removeEventListener("error", done);
      resolve(drawn());
    };
    image.addEventListener("load", done);
    image.addEventListener("error", done);
  });
}

/**
 * Load a cover once, sample it at 32x32, remember the answer and hand it to everyone waiting.
 *
 * The element on screen is tried first: it made the same CORS request, so drawing it costs no
 * request and no second decode. A cover that is not mounted, or one whose canvas cannot be read,
 * is fetched here instead, which is exactly what this did before.
 */
function readCoverPalette(imageUrl: string): Promise<Palette | null> {
  const mounted = mountedCover(imageUrl);
  const sampled = mounted ? sampleMounted(mounted) : Promise.resolve(undefined);
  return sampled
    .then((palette) => (palette === undefined ? loadCoverPalette(imageUrl) : palette))
    .then((palette) => {
      rememberPalette(imageUrl, palette);
      loading.delete(imageUrl);
      return palette;
    });
}

/** Read a cover with its own image element, for one that is not on screen. */
function loadCoverPalette(imageUrl: string): Promise<Palette | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    // Read the original cover URL directly; this runs before the SVG crop or any shelf lighting.
    const finish = (palette: Palette | null) => {
      image.onload = null;
      image.onerror = null;
      resolve(palette);
    };
    image.onerror = () => finish(null);
    image.onload = () => finish(paletteFromImage(image) ?? null);
    image.src = imageUrl;
  });
}
