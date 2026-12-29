import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Catalog, SearchKind } from "./lib/spotify/catalog";
import { Artwork } from "./Artwork";
import type { Album, Artist, Playlist } from "./lib/spotify/types";
import type { Track } from "./lib/playback";
import type { Route } from "./App";
import { formatRelease, formatTime, plural } from "./lib/format";
import { isConnectionProblem } from "./lib/connection-notice";
import { ConnectionNotice } from "./ConnectionNotice";
import {
  createPageRequestGate,
  isStale,
  mergePage,
  pageRequestKey,
} from "./lib/search-paging";
import {
  coerceSort,
  sortLabel,
  sortOptionsFor,
  sortResults,
  type SortKey,
} from "./lib/sort";

type Filter = "all" | SearchKind;


const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "tracks", label: "Tracks" },
  { key: "artists", label: "Artists" },
  { key: "albums", label: "Albums" },
  { key: "playlists", label: "Playlists" },
];

type Results = {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
};


type EntryKind = Exclude<SearchKind, "tracks">;

/** An artist, album or playlist, reduced to what a row shows. */
type Entry = {
  id: string;
  uri: string;
  route: Route;
  name: string;
  meta: string;
  image?: string;
  /** The same picture at the size a 48px row draws, so a row does not load the lead's cover. */
  thumbImage?: string;
  /** The same picture at the size the 160px lead card draws, which is smaller than the cover. */
  leadImage?: string;
};

const emptyResults = (): Results => ({ tracks: [], artists: [], albums: [], playlists: [] });

const noTotals: Record<SearchKind, number> = { tracks: 0, artists: 0, albums: 0, playlists: 0 };


const noDone: Record<SearchKind, boolean> = {
  tracks: false,
  artists: false,
  albums: false,
  playlists: false,
};

const trackMeta = (track: Track): string =>
  track.album ? `${track.artist} — ${track.album}` : track.artist;

const artistEntry = (artist: Artist): Entry => ({
  id: artist.id,
  uri: artist.uri,
  route: { name: "artist", id: artist.id },
  name: artist.name,
  meta:

    typeof artist.popularity === "number" ? `Artist · popularity ${artist.popularity}` : "Artist",
  image: artist.image,
  thumbImage: artist.thumbImage,
  leadImage: artist.leadImage,
});

const albumEntry = (album: Album): Entry => ({
  id: album.id,
  uri: album.uri,
  route: { name: "album", id: album.id },
  name: album.name,
  meta: [album.artists, formatRelease(album.releaseDate, album.releasePrecision), album.albumType]
    .filter(Boolean)
    .join(" · "),
  image: album.image,
  thumbImage: album.thumbImage,
  leadImage: album.leadImage,
});

const playlistEntry = (playlist: Playlist): Entry => ({

  id: playlist.id,
  uri: playlist.uri,
  route: { name: "playlist", id: playlist.id },
  name: playlist.name,
  meta: [
    playlist.owner ? `By ${playlist.owner}` : "Playlist",
    typeof playlist.trackCount === "number" ? plural(playlist.trackCount, "track") : "",
  ]
    .filter(Boolean)
    .join(" · "),
  image: playlist.image,
  thumbImage: playlist.thumbImage,
  leadImage: playlist.leadImage,
});

/**
 * The last search that was committed. A result opens as its own route, so this page unmounts
 * and mounts again on the way back; without this the field came back empty and the results
 * were gone. The term is re-run on return, so the answer is current rather than restored.
 */
let lastQuery = "";

export function Search({
  catalog,
  currentUri,

  onPlayTracks,
  onPlayContext,
  onOpen,
}: {
  catalog: Catalog;
  currentUri?: string;
  onPlayTracks: (uris: string[], startUri?: string) => void;
  onPlayContext: (uri: string) => void;
  onOpen: (route: Route) => void;
}) {
  const [draft, setDraft] = useState(lastQuery);
  const [draftRevision, setDraftRevision] = useState(0);
  const [queryRevision, setQueryRevision] = useState(0);
  const [query, setQuery] = useState(lastQuery);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<SortKey>("relevance");
  const [results, setResults] = useState<Results>(emptyResults);
  const [totals, setTotals] = useState<Record<SearchKind, number>>(noTotals);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  // A lapsed token is not "something went wrong": the screen has one thing to offer.
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [done, setDone] = useState<Record<SearchKind, boolean>>(noDone);
  const requestId = useRef(0);
  // Mirrors the rendered results so a page that arrives later can be merged
  // against what is actually on screen, not against a stale closure.
  const resultsRef = useRef(results);
  const pageRequests = useRef(createPageRequestGate());
  const activeController = useRef<AbortController | null>(null);

  const commitResults = (next: Results) => {
    resultsRef.current = next;
    setResults(next);
  };

  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  // Debounce typing. A slow earlier request is discarded by requestId, so a late
  // answer can never replace a newer one.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      lastQuery = draft.trim();
      setQuery(lastQuery);
      setQueryRevision(draftRevision);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [draft, draftRevision]);

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    activeController.current?.abort();
    activeController.current = controller;
    // Paging state belongs to one query and filter.
    setLoadingMore(false);
    setDone(noDone);
    if (!query) {
      commitResults(emptyResults());
      setTotals(noTotals);
      setLoading(false);
      setError("");
      return () => {
        controller.abort();
        activeController.current?.abort();
        activeController.current = null;
      };
    }
    setLoading(true);

    setError("");
    setConnectionFailed(false);
    const run = async () => {
      try {
        if (filter === "all") {
          const [tracks, artists, albums, playlists] = await Promise.all([
            catalog.searchTracks(query, 0, controller.signal),
            catalog.searchArtists(query, 0, controller.signal),
            catalog.searchAlbums(query, 0, controller.signal),
            catalog.searchPlaylists(query, 0, controller.signal),
          ]);
          if (id !== requestId.current) return;
          commitResults({
            tracks: tracks.items,
            artists: artists.items,
            albums: albums.items,
            playlists: playlists.items,
          });
          setTotals({
            tracks: tracks.total,
            artists: artists.total,
            albums: albums.total,
            playlists: playlists.total,
          });
        } else if (filter === "tracks") {
          const page = await catalog.searchTracks(query, 0, controller.signal);
          if (id !== requestId.current) return;
          commitResults({ ...emptyResults(), tracks: page.items });
          setTotals({ ...noTotals, tracks: page.total });
        } else if (filter === "artists") {
          const page = await catalog.searchArtists(query, 0, controller.signal);
          if (id !== requestId.current) return;
          commitResults({ ...emptyResults(), artists: page.items });

          setTotals({ ...noTotals, artists: page.total });
        } else if (filter === "albums") {
          const page = await catalog.searchAlbums(query, 0, controller.signal);
          if (id !== requestId.current) return;
          commitResults({ ...emptyResults(), albums: page.items });
          setTotals({ ...noTotals, albums: page.total });
        } else {
          const page = await catalog.searchPlaylists(query, 0, controller.signal);
          if (id !== requestId.current) return;
          commitResults({ ...emptyResults(), playlists: page.items });
          setTotals({ ...noTotals, playlists: page.total });
        }
      } catch (cause) {
        if (id !== requestId.current || controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Search did not work.");
        setConnectionFailed(isConnectionProblem(cause));
        commitResults(emptyResults());

      } finally {
        if (id === requestId.current) setLoading(false);
      }
    };
    void run();
    return () => {
      controller.abort();
      activeController.current?.abort();
      activeController.current = null;
    };
  }, [query, queryRevision, filter, catalog]);

  const loadMore = useCallback(async () => {
    if (filter === "all" || loading || loadingMore || !query || draft.trim() !== query) return;
    const kind = filter;
    const offset = resultsRef.current[kind].length;
    if (!offset) return;

    const askedFor = query;
    const requestKey = pageRequestKey(askedFor, kind, offset);
    if (!pageRequests.current.acquire(requestKey)) return;

    // Take the guard at request time. A response that lands after the query or the
    // filter has changed is dropped instead of being appended to newer results.
    const id = ++requestId.current;
    const controller = new AbortController();
    activeController.current?.abort();
    activeController.current = controller;

    const finish = <T extends { id: string }>(items: T[], page: { items: T[]; total: number }) => {
      if (isStale(id, requestId.current)) return;
      const merged = mergePage({ items, total: items.length, done: false }, page);
      commitResults({ ...resultsRef.current, [kind]: merged.items } as Results);
      setTotals((values) => ({ ...values, [kind]: page.total }));
      setDone((values) => ({ ...values, [kind]: merged.done }));
    };

    setLoadingMore(true);
    setError("");
    try {
      if (kind === "tracks") {
        const page = await catalog.searchTracks(askedFor, offset, controller.signal);
        finish(resultsRef.current.tracks, page);

      } else if (kind === "artists") {
        const page = await catalog.searchArtists(askedFor, offset, controller.signal);
        finish(resultsRef.current.artists, page);
      } else if (kind === "albums") {
        const page = await catalog.searchAlbums(askedFor, offset, controller.signal);
        finish(resultsRef.current.albums, page);
      } else {
        const page = await catalog.searchPlaylists(askedFor, offset, controller.signal);
        finish(resultsRef.current.playlists, page);
      }
    } catch (cause) {
      if (isStale(id, requestId.current) || controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "Search did not work.");
        setConnectionFailed(isConnectionProblem(cause));
    } finally {
      pageRequests.current.release(requestKey);
      if (!isStale(id, requestId.current)) setLoadingMore(false);
      if (activeController.current === controller) activeController.current = null;
    }

  }, [catalog, draft, filter, loading, loadingMore, query]);

  const kindForSort: SearchKind = filter === "all" ? "tracks" : filter;
  const activeSort = coerceSort(kindForSort, sort);
  const sortChoices = sortOptionsFor(kindForSort);

  const sorted = useMemo(() => {
    if (filter === "all") return results;
    return {
      ...results,
      tracks:
        filter === "tracks"
          ? sortResults(
              results.tracks.map((track) => ({ ...track, name: track.title })),
              activeSort,
            )

          : results.tracks,
      artists: filter === "artists" ? sortResults(results.artists, activeSort) : results.artists,
      albums: filter === "albums" ? sortResults(results.albums, activeSort) : results.albums,
      playlists:
        filter === "playlists" ? sortResults(results.playlists, activeSort) : results.playlists,
    };
  }, [activeSort, filter, results]);

  const playFrom = (startUri: string) =>
    onPlayTracks(
      sorted.tracks.map((track) => track.id),
      startUri,
    );

  const anyResults =
    sorted.tracks.length + sorted.artists.length + sorted.albums.length + sorted.playlists.length > 0;


  const entries: Record<EntryKind, Entry[]> = {
    artists: sorted.artists.map(artistEntry),
    albums: sorted.albums.map(albumEntry),
    playlists: sorted.playlists.map(playlistEntry),
  };

  // The top result: an exactly named artist, otherwise the first item available.
  const exact =
    filter === "all"
      ? entries.artists.find((entry) => entry.name.toLowerCase() === query.toLowerCase())
      : undefined;
  const leadKind: SearchKind | undefined =
    filter !== "all"
      ? filter
      : exact

        ? "artists"
        : (["tracks", "artists", "albums", "playlists"] as const).find(
            (kind) => sorted[kind].length > 0,
          );
  const leadEntry = leadKind && leadKind !== "tracks" ? (exact ?? entries[leadKind][0]) : undefined;
  const leadTrack = leadKind === "tracks" ? sorted.tracks[0] : undefined;

  const hasMore = (kind: SearchKind) => filter === "all" && totals[kind] > sorted[kind].length;

  const heading = (kind: SearchKind) => (
    <div className="s-head">
      <h2>{FILTERS.find((entry) => entry.key === kind)?.label}</h2>
      {hasMore(kind) && (
        <button className="s-link" onClick={() => setFilter(kind)}>
          See all {totals[kind]} {kind}
        </button>

      )}
    </div>
  );

  const thumb = (image: string | undefined, className: string) =>
    <Artwork className={className} src={image} fallback={<span className={className} />} />;

  const entrySection = (kind: EntryKind) => {
    if (filter !== "all" && filter !== kind) return null;
    const rest = entries[kind].filter((entry) => entry.id !== leadEntry?.id);
    if (!rest.length && !hasMore(kind)) return null;
    return (
      <section className="s-section">
        {heading(kind)}
        <ul className="s-rows">
          {rest.map((entry, index) => (

            <li className="s-row" key={`${entry.id}-${index}`}>
              {thumb(entry.thumbImage ?? entry.image, kind === "artists" ? "s-thumb s-round" : "s-thumb")}
              <button className="s-open" onClick={() => onOpen(entry.route)}>
                {entry.name}
                <span className="s-meta">{entry.meta}</span>
              </button>
              <button
                className="s-key s-small"
                aria-label={`Play ${entry.name}`}
                onClick={() => onPlayContext(entry.uri)}
              >
                Play
              </button>
            </li>
          ))}
        </ul>

      </section>
    );
  };

  return (
    <section className="page s-root">
      <div className="s-shell">
        <div className="s-top">
          <h1 className="s-title">Search</h1>
          <input
            className="s-input"
            type="search"
            autoFocus
            aria-label="Search Spotify"
            placeholder="Tracks, artists, albums, playlists"
            value={draft}

            onChange={(event) => {
              requestId.current += 1;
              activeController.current?.abort();
              setDraft(event.target.value);
              setDraftRevision((revision) => revision + 1);
            }}
          />
          {draft && (
            <button
              className="s-link"
              onClick={() => {
                requestId.current += 1;
                activeController.current?.abort();
                setDraft("");
                setDraftRevision((revision) => revision + 1);
              }}
            >
              Clear
            </button>
          )}
        </div>

        <div className="s-bar">
          <div className="s-tabs" role="tablist" aria-label="Result type">
            {FILTERS.map((entry) => (
              <button
                className="s-key"
                key={entry.key}
                role="tab"

                aria-selected={filter === entry.key}
                aria-pressed={filter === entry.key}
                onClick={() => {
                  requestId.current += 1;
                  activeController.current?.abort();
                  setFilter(entry.key);
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>
          {filter !== "all" && (
            <div className="s-sort">
              <label htmlFor="sort">Sort</label>
              <select
                id="sort"
                value={activeSort}
                onChange={(event) => setSort(event.target.value as SortKey)}
              >

                {sortChoices.map((choice) => (
                  <option key={choice} value={choice}>
                    {sortLabel(choice)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="s-label">
          {error && connectionFailed && (
            <ConnectionNotice message={error} onOpenSettings={() => onOpen({ name: "settings" })} />
          )}
          {error && !connectionFailed && (
            <p className="s-note" role="alert">
              {error}
            </p>
          )}

          {loading && (
            <p className="s-note" role="status">
              Searching Spotify…
            </p>
          )}
          {!loading && !error && query && !anyResults && (
            <p className="s-note" role="status">
              Nothing on Spotify matched “{query}”.
            </p>
          )}
          {!query && !loading && (
            <p className="s-note">
              Search the Spotify catalogue. Sorting applies to the results already loaded.
            </p>
          )}


          {leadTrack && (
            <div className="s-lead">
              {leadTrack.artworkUrl &&
                thumb(leadTrack.leadArtworkUrl ?? leadTrack.artworkUrl, "s-lead-art")}
              <div className="s-lead-text">
                <strong className="s-lead-name">{leadTrack.title}</strong>
                <span className="s-meta">{trackMeta(leadTrack)}</span>
                <button
                  className="s-key s-play"
                  aria-label={`Play ${leadTrack.title}`}
                  onClick={() => playFrom(leadTrack.id)}
                >
                  Play
                </button>
              </div>
            </div>
          )}

          {leadEntry && (
            <div className="s-lead">
              {(leadEntry.leadImage ?? leadEntry.image) &&
                thumb(
                  leadEntry.leadImage ?? leadEntry.image,
                  leadKind === "artists" ? "s-lead-art s-round" : "s-lead-art",
                )}
              <div className="s-lead-text">
                <button className="s-open" onClick={() => onOpen(leadEntry.route)}>
                  <strong className="s-lead-name">{leadEntry.name}</strong>
                  <span className="s-meta">{leadEntry.meta}</span>
                </button>
                <div>
                  <button
                    className="s-key s-play"
                    aria-label={`Play ${leadEntry.name}`}

                    onClick={() => onPlayContext(leadEntry.uri)}
                  >
                    Play
                  </button>
                </div>
              </div>
            </div>
          )}

          {(filter === "all" || filter === "tracks") && sorted.tracks.length > 0 && (
            <section className="s-section">
              {heading("tracks")}
              <ol className="s-tracks">
                {sorted.tracks.map((track, index) => {
                  const current = track.id === currentUri;
                  return (

                    <li key={`${track.id}-${index}`}>
                      <button
                        className="s-track"
                        aria-current={current || undefined}
                        onClick={() => playFrom(track.id)}
                      >
                        <span>{current ? "▶" : index + 1}</span>
                        <span>
                          <strong>{track.title}</strong>
                          <span className="s-meta">{trackMeta(track)}</span>
                        </span>
                        <span>{formatTime(track.durationMs)}</span>
                      </button>
                    </li>
                  );
                })}

              </ol>
            </section>
          )}
          {entrySection("artists")}
          {entrySection("albums")}
          {entrySection("playlists")}

          {filter !== "all" && !loading && sorted[filter].length > 0 && (
            <div className="s-more">
              {done[filter] ? (
                <p role="status">That is everything Spotify returned for this search.</p>
              ) : (
                <button className="s-key" disabled={loadingMore} onClick={() => void loadMore()}>
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              )}

            </div>
          )}
        </div>
      </div>
    </section>
  );
}
