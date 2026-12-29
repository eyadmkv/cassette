/**
 * What the print line under a record's name says.
 *
 * It is the one place a page states facts about an object in words, so the merge between a local
 * album and the same album on Spotify is told here rather than with a badge on a track row: the
 * same song is the same row, and the row already has a playing state.
 */

export type RecordPrint = {
  /** Spotify's own word for the release: album, single, EP. */
  albumType?: string;
  /** The release date as the page already formats it, or nothing. */
  release?: string;
  /** Every track on the record, whichever copy answers. */
  totalTracks?: number;
  /** How many of those tracks exist on this computer. */
  onThisComputer?: number;
  /** The path tail of a folder tape, which stands where the count would when it is a path. */
  folder?: string;
  /** A folder tape's own count, printed even when line 2 of the spine carries the path. */
  count?: number;
};

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;

export function recordPrint(parts: RecordPrint): string {
  const lines: string[] = [];
  if (parts.albumType) lines.push(parts.albumType);
  if (parts.release) lines.push(parts.release);
  if (parts.totalTracks !== undefined) lines.push(plural(parts.totalTracks, "track"));
  if (parts.onThisComputer) lines.push(`${parts.onThisComputer} on this computer`);
  // A folder tape's print line is count · path tail, so the person can see which folder this is
  // without the spine having to carry both.
  if (parts.folder) {
    const count = parts.count !== undefined ? plural(parts.count, "track") : undefined;
    if (count && parts.totalTracks === undefined) lines.splice(lines.length, 0, count);
    lines.push(parts.folder);
  }
  return lines.join(" · ");
}
