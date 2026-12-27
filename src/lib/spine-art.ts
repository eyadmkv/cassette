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

/** Sample the cover through a CORS-enabled image, then use the existing palette logic. */
export function sampleCoverPalette(
  imageUrl: string | undefined,
  signal?: AbortSignal,
): Promise<Palette | null> {
  if (!imageUrl || typeof window === "undefined" || signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    // Read the original cover URL directly; this runs before the SVG crop or any shelf lighting.
    const finish = (palette: Palette | null) => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", onAbort);
      resolve(palette);
    };
    const onAbort = () => finish(null);
    image.onerror = () => finish(null);
    image.onload = () => {
      try {
        const side = 32;
        const canvas = document.createElement("canvas");
        canvas.width = side;
        canvas.height = side;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return finish(null);
        context.drawImage(image, 0, 0, side, side);
        const pixels = context.getImageData(0, 0, side, side).data;
        const samples: Rgb[] = [];
        for (let index = 0; index < pixels.length; index += 16) {
          if (pixels[index + 3] >= 128) samples.push([pixels[index], pixels[index + 1], pixels[index + 2]]);
        }
        finish(samples.length ? paletteFromSamples(samples) : null);
      } catch {
        finish(null);
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    image.src = imageUrl;
  });
}
