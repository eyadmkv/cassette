/**
 * Read the cover's colours.
 *
 * The image is requested with CORS so the canvas is allowed to be read; a cover that
 * refuses, or a window that cannot decode it, leaves the default palette in place,
 * which is the deck as it was. Nothing here is load-bearing for playback.
 */
import { paletteFromSamples, type Palette, type Rgb } from "./palette";

const SAMPLE_SIZE = 24;

const load = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The cover could not be read."));
    image.src = url;
  });

export async function paletteFromArtwork(url: string): Promise<Palette | null> {
  if (typeof document === "undefined" || !url) return null;
  try {
    const image = await load(url);
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const { data } = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const samples: Rgb[] = [];
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] < 128) continue;
      samples.push([data[index], data[index + 1], data[index + 2]]);
    }
    if (!samples.length) return null;
    return paletteFromSamples(samples);
  } catch {
    return null;
  }
}
