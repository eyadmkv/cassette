import type { ShelfItem } from "../Shelf";
import { plural } from "./format";
import type { Playlist } from "./spotify/types";

/**
 * A playlist is a mixtape: the cover the playlist already has, printed with the playlist's name
 * and how many tracks it holds. The count also sets the tape's width, through the same rule the
 * albums use, so a long playlist stands fat. A playlist with no cover is the one case that keeps
 * the plain paper label, which is the same answer an album with no cover gets: no hole in the
 * tape, a label where the picture would be.
 */
export function mixtapeItem(playlist: Playlist): ShelfItem {
  const cover = playlist.image;
  return {
    id: playlist.id,
    name: playlist.name,
    by: "",
    uri: playlist.uri,
    trackCount: playlist.trackCount,
    image: playlist.image,
    // A tape's face is about 110px wide, so it asks for the cover at that size rather than the
    // largest one Spotify has. The shelf already prefers this when it is there.
    spineImage: playlist.spineImage,
    face: cover ? "art" : "paper",
    subtitle: playlist.trackCount ? plural(playlist.trackCount, "track") : undefined,
  };
}
