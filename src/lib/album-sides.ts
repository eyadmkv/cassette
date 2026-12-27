import type { Track } from "./playback";

export type AlbumSide = {
  label: string;
  discNumber: number;
  tracks: Track[];
};

function sideLetter(index: number): string {
  let remainder = index + 1;
  let label = "";
  while (remainder > 0) {
    remainder -= 1;
    label = String.fromCharCode(65 + (remainder % 26)) + label;
    remainder = Math.floor(remainder / 26);
  }
  return label;
}

/** Return honest multi-disc groups only; never invent a midpoint side boundary. */
export function groupAlbumSides(tracks: readonly Track[]): AlbumSide[] | null {
  if (!tracks.length || tracks.some((track) => !Number.isSafeInteger(track.discNumber) || (track.discNumber ?? 0) < 1)) {
    return null;
  }

  const discs = new Map<number, Track[]>();
  tracks.forEach((track) => {
    const number = track.discNumber as number;
    const group = discs.get(number) ?? [];
    group.push(track);
    discs.set(number, group);
  });
  if (discs.size < 2) return null;

  return [...discs.entries()]
    .sort(([left], [right]) => left - right)
    .map(([discNumber, sideTracks], index) => ({
      label: sideLetter(index),
      discNumber,
      tracks: sideTracks,
    }));
}
