import {
  DEFAULT_PALETTE,
  inkOn,
  paletteFromSamples,
  type Palette,
  type Rgb,
} from "./palette";

const SPINE_WIDTH = 44;
const SPINE_HEIGHT = 200;
const TITLE_LENGTH = 132;

/** Wrap only between words. A long single word stays whole and scales to fit. */
export function wrapSpineTitle(title: string, maxChars = 14): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return ["UNTITLED"];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) {
      line = word;
    } else if (line.length + word.length + 1 <= maxChars) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const xmlText = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const catalogueMark = (id: string): string => {
  const suffix = id.replace(/[^a-z0-9]/gi, "").slice(-5).toUpperCase();
  return suffix || "00001";
};

export function generatedSpineSvg(
  title: string,
  albumId: string,
  palette: Palette = DEFAULT_PALETTE,
): string {
  const lines = wrapSpineTitle(title);
  const lane = 36 / lines.length;
  const titleElements = lines
    .map((line, index) => {
      const fontSize = Math.max(5, Math.min(10, lane * 0.72, TITLE_LENGTH / (line.length * 0.7)));
      const estimatedLength = Math.max(34, Math.min(TITLE_LENGTH, line.length * fontSize * 0.62));
      const offset = (index - (lines.length - 1) / 2) * lane;
      const baselineY = 100 + offset;
      return `<text x="22" y="${baselineY.toFixed(1)}" transform="rotate(-90 22 100)" text-anchor="middle" dominant-baseline="central" font-family="Archivo,Segoe UI,sans-serif" font-size="${fontSize.toFixed(1)}" font-weight="700" fill="${palette.onAccent}" textLength="${estimatedLength.toFixed(1)}" lengthAdjust="spacingAndGlyphs">${xmlText(line)}</text>`;
    })
    .join("");
  const mark = catalogueMark(albumId);
  const smallInk = inkOn(palette.accentDeep);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SPINE_WIDTH}" height="${SPINE_HEIGHT}" viewBox="0 0 ${SPINE_WIDTH} ${SPINE_HEIGHT}"><rect width="44" height="200" fill="${palette.shellTint}"/><rect x="2" y="2" width="40" height="20" rx="1" fill="${palette.accent}"/><text x="22" y="14" text-anchor="middle" font-family="Archivo,Segoe UI,sans-serif" font-size="5" font-weight="700" letter-spacing=".3" fill="${palette.onAccent}">CAT. ${mark}</text><rect x="4" y="27" width="36" height="144" rx="1" fill="${palette.accentDeep}"/><rect x="6" y="29" width="32" height="140" fill="${palette.accent}"/>${titleElements}<rect x="2" y="176" width="40" height="22" rx="1" fill="${palette.accentDeep}"/><text x="22" y="190" text-anchor="middle" font-family="Archivo,Segoe UI,sans-serif" font-size="5" font-weight="600" fill="${smallInk}">SIDE ${mark}</text></svg>`;
}

export function generatedSpineDataUri(title: string, albumId: string, palette: Palette): string {
  return `data:image/svg+xml,${encodeURIComponent(generatedSpineSvg(title, albumId, palette))}`;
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
          if (pixels[index + 3] >= 128) {
            samples.push([pixels[index], pixels[index + 1], pixels[index + 2]]);
          }
        }
        finish(samples.length ? paletteFromSamples(samples) : null);
      } catch {
        // If the cover cannot be sampled, Shelf keeps the normal cropped cover.
        finish(null);
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    image.src = imageUrl;
  });
}
