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
export type SpineSide = "A" | "B";

const xmlText = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const xmlAttribute = (value: string): string =>
  xmlText(value).replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/**
 * Build the artwork area of a cassette spine. The case frame belongs to the
 * containing shelf component, not this SVG.
 */
export function generatedSpineSvg(
  coverUrl: string | undefined,
  side: SpineSide = "A",
  palette: Palette = DEFAULT_PALETTE,
): string {
  const [hue, saturation] = rgbToHsl(hexToRgb(palette.accentDeep));
  const bottomShade = hslToHex(hue, saturation, 0.12);
  // Album art is square, so slice crops horizontally here; the 34% vertical
  // object-position used in the mock does not shift square covers.
  const background = coverUrl
    ? `<image x="0" y="0" width="${SPINE_WIDTH}" height="${SPINE_HEIGHT}" preserveAspectRatio="xMidYMid slice" href="${xmlAttribute(coverUrl)}"/>`
    : `<rect width="${SPINE_WIDTH}" height="${SPINE_HEIGHT}" fill="${palette.accentDeep}"/>`;
  const scrims = coverUrl
    ? `<defs><linearGradient id="spine-top-scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.accentDeep}" stop-opacity=".92"/><stop offset="1" stop-color="${palette.accentDeep}" stop-opacity="0"/></linearGradient><linearGradient id="spine-bottom-scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bottomShade}" stop-opacity="0"/><stop offset="1" stop-color="${bottomShade}" stop-opacity=".97"/></linearGradient></defs><rect width="${SPINE_WIDTH}" height="54" fill="url(#spine-top-scrim)"/><rect y="114" width="${SPINE_WIDTH}" height="86" fill="url(#spine-bottom-scrim)"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SPINE_WIDTH}" height="${SPINE_HEIGHT}" viewBox="0 0 ${SPINE_WIDTH} ${SPINE_HEIGHT}">${background}${scrims}<text x="22" y="194" text-anchor="middle" font-family="Archivo,Segoe UI,sans-serif" font-size="4" font-weight="700" letter-spacing=".4" fill="#eef4f8">SIDE ${side}</text></svg>`;
}

export function generatedSpineDataUri(
  coverUrl: string | undefined,
  side: SpineSide = "A",
  palette: Palette = DEFAULT_PALETTE,
): string {
  return `data:image/svg+xml,${encodeURIComponent(generatedSpineSvg(coverUrl, side, palette))}`;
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
