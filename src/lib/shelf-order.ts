import type { Track } from "./playback";
import type { Album } from "./spotify/types";
import type { ShelfOrder } from "./shelf-settings";

const compareText = (left: string, right: string): number =>
  left.localeCompare(right, undefined, { sensitivity: "base", numeric: true });

/** Undefined when there is no readable date, so that none is made up. */
function addedTime(album: Album): number | undefined {
  const time = Date.parse(album.addedAt ?? "");
  return Number.isNaN(time) ? undefined : time;
}

function albumIdFromUri(uri?: string): string | undefined {
  if (!uri) return undefined;
  const parts = uri.split(":");
  return parts.length >= 3 && parts[0] === "spotify" && parts[1] === "album"
    ? parts[parts.length - 1]
    : uri;
}

/** Sort saved albums using only current catalog facts and the recent-track response. */
export function sortShelfAlbums(
  albums: readonly Album[],
  order: ShelfOrder,
  recentlyPlayed: readonly Track[] = [],
): Album[] {
  const savedOrder = new Map(albums.map((album, index) => [album.id, index]));
  const playedOrder = new Map<string, number>();
  if (order === "recently-played") {
    recentlyPlayed.forEach((track, index) => {
      const id = albumIdFromUri(track.albumId);
      if (id && savedOrder.has(id) && !playedOrder.has(id)) playedOrder.set(id, index);
    });
  }

  return [...albums].sort((left, right) => {
    if (order === "artist-a-z") {
      return (
        compareText(left.artists, right.artists) ||
        compareText(left.name, right.name) ||
        compareText(left.id, right.id)
      );
    }
    if (order === "added") {
      const leftAdded = addedTime(left);
      const rightAdded = addedTime(right);
      if (leftAdded !== undefined || rightAdded !== undefined) {
        if (leftAdded === undefined) return 1;
        if (rightAdded === undefined) return -1;
        if (leftAdded !== rightAdded) return rightAdded - leftAdded;
      }
    }
    const leftPlayed = playedOrder.get(left.id);
    const rightPlayed = playedOrder.get(right.id);
    if (leftPlayed !== undefined || rightPlayed !== undefined) {
      if (leftPlayed === undefined) return 1;
      if (rightPlayed === undefined) return -1;
      if (leftPlayed !== rightPlayed) return leftPlayed - rightPlayed;
    }
    return (savedOrder.get(left.id) ?? 0) - (savedOrder.get(right.id) ?? 0);
  });
}
