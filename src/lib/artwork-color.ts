/**
 * Read the cover's colours for the deck.
 *
 * The deck and the shelf want the same thing from the same cover, so this is the shelf's sampler
 * rather than a second one: one cache, one read, one decode, and the same 32x32 sample, so an
 * entry written by either caller is valid for the other. A cover that refuses CORS, or a window
 * that cannot decode it, leaves the default palette in place, which is the deck as it was.
 * Nothing here is load-bearing for playback.
 */
import type { Palette } from "./palette";
import { sampleCoverPalette } from "./spine-art";

export function paletteFromArtwork(url: string): Promise<Palette | null> {
  return sampleCoverPalette(url);
}
