import type { ShelfItem } from "../Shelf";
import { plural } from "./format";
import type { Playlist } from "./spotify/types";

/**
 * A playlist is a mixtape: a tape with a paper label instead of a cover, printed with the
 * playlist's name and how many tracks it holds. The count also sets the tape's width, through
 * the same rule the albums use, so a long playlist stands fat.
 */
export function mixtapeItem(playlist: Playlist): ShelfItem {
  return {
    id: playlist.id,
    name: playlist.name,
    by: "",
    uri: playlist.uri,
    trackCount: playlist.trackCount,
    face: "paper",
    subtitle: playlist.trackCount ? plural(playlist.trackCount, "track") : undefined,
  };
}
