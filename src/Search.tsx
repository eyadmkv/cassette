import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Catalog, SearchKind } from "./lib/spotify/catalog";
import type { Album, Artist, Playlist } from "./lib/spotify/types";
import type { Track } from "./lib/playback";
import type { Route } from "./App";
import { TrackList } from "./TrackList";
import { formatRelease, plural } from "./lib/format";
import { isStale, mergePage } from "./lib/search-paging";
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

const emptyResults = (): Results => ({ tracks: [], artists: [], albums: [], playlists: [] });

const noTotals: Record<SearchKind, number> = { tracks: 0, artists: 0, albums: 0, playlists: 0 };

const noDone: Record<SearchKind, boolean> = {
  tracks: false,
  artists: false,
  albums: false,
  playlists: false,
};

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
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<SortKey>("relevance");
  const [results, setResults] = useState<Results>(emptyResults);
  const [totals, setTotals] = useState<Record<SearchKind, number>>(noTotals);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Record<SearchKind, boolean>>(noDone);
  const requestId = useRef(0);
  // Mirrors the rendered results so a page that arrives later can be merged
  // against what is actually on screen, not against a stale closure.
  const resultsRef = useRef(results);
  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  // Debounce typing. A slow earlier request is discarded by requestId, so a late
  // answer can never replace a newer one.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(draft.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    const id = ++requestId.current;
    if (!query) {
      setResults(emptyResults());
      setTotals(noTotals);
      setLoading(false);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    const run = async () => {
      try {
        if (filter === "all") {
          const [tracks, artists, albums, playlists] = await Promise.all([
            catalog.searchTracks(query),
            catalog.searchArtists(query),
            catalog.searchAlbums(query),
            catalog.searchPlaylists(query),
          ]);
          if (id !== requestId.current) return;
          setResults({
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
          const page = await catalog.searchTracks(query);
          if (id !== requestId.current) return;
          setResults({ ...emptyResults(), tracks: page.items });
          setTotals({ ...noTotals, tracks: page.total });
        } else if (filter === "artists") {
          const page = await catalog.searchArtists(query);
          if (id !== requestId.current) return;
          setResults({ ...emptyResults(), artists: page.items });
          setTotals({ ...noTotals, artists: page.total });
        } else if (filter === "albums") {
          const page = await catalog.searchAlbums(query);
          if (id !== requestId.current) return;
          setResults({ ...emptyResults(), albums: page.items });
          setTotals({ ...noTotals, albums: page.total });
        } else {
          const page = await catalog.searchPlaylists(query);
          if (id !== requestId.current) return;
          setResults({ ...emptyResults(), playlists: page.items });
          setTotals({ ...noTotals, playlists: page.total });
        }
      } catch (cause) {
        if (id !== requestId.current) return;
        setError(cause instanceof Error ? cause.message : "Search did not work.");
        setResults(emptyResults());
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    };
    void run();
  }, [query, filter, catalog]);

  const loadMore = useCallback(async () => {
    if (filter === "all" || loadingMore || !query) return;
    const kind = filter;
    const offset = resultsRef.current[kind].length;
    if (!offset) return;

    // Take the guard at request time. A response that lands after the query or the
    // filter has changed is dropped instead of being appended to newer results.
    const id = ++requestId.current;
    const askedFor = query;

    const finish = <T extends { id: string }>(items: T[], page: { items: T[]; total: number }) => {
      if (isStale(id, requestId.current)) return;
      const merged = mergePage({ items, total: items.length, done: false }, page);
      setResults((current) => ({ ...current, [kind]: merged.items }) as Results);
      setTotals((values) => ({ ...values, [kind]: page.total }));
      setDone((values) => ({ ...values, [kind]: merged.done }));
    };

    setLoadingMore(true);
    try {
      if (kind === "tracks") {
        const page = await catalog.searchTracks(askedFor, offset);
        finish(resultsRef.current.tracks, page);
      } else if (kind === "artists") {
        const page = await catalog.searchArtists(askedFor, offset);
        finish(resultsRef.current.artists, page);
      } else if (kind === "albums") {
        const page = await catalog.searchAlbums(askedFor, offset);
        finish(resultsRef.current.albums, page);
      } else {
        const page = await catalog.searchPlaylists(askedFor, offset);
        finish(resultsRef.current.playlists, page);
      }
    } catch (cause) {
      if (isStale(id, requestId.current)) return;
      setError(cause instanceof Error ? cause.message : "Search did not work.");
    } finally {
      if (!isStale(id, requestId.current)) setLoadingMore(false);
    }
  }, [catalog, filter, loadingMore, query]);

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

  const uris = (tracks: Track[]) => tracks.map((track) => track.id);
  const anyResults =
    sorted.tracks.length + sorted.artists.length + sorted.albums.length + sorted.playlists.length > 0;

  const section = (kind: SearchKind, body: React.ReactNode) => {
    if (filter !== "all" && filter !== kind) return null;
    if (!sorted[kind].length) return null;
    return (
      <section className="result-section">
        <div className="result-head">
          <h2>{FILTERS.find((entry) => entry.key === kind)?.label}</h2>
          {filter === "all" && totals[kind] > sorted[kind].length && (
            <button className="text" onClick={() => setFilter(kind)}>
              See all {totals[kind]} {kind}
            </button>
          )}
        </div>
        {body}
      </section>
    );
  };

  return (
    <section className="page search">
      <h1>Search</h1>

      <div className="search-bar">
        <input
          type="search"
          autoFocus
          aria-label="Search Spotify"
          placeholder="Tracks, artists, albums, playlists"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        {draft && (
          <button className="text" onClick={() => setDraft("")}>
            Clear
          </button>
        )}
      </div>

      <div className="tabs" role="tablist" aria-label="Result type">
        {FILTERS.map((entry) => (
          <button
            key={entry.key}
            role="tab"
            aria-selected={filter === entry.key}
            aria-pressed={filter === entry.key}
            onClick={() => setFilter(entry.key)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {filter !== "all" && (
        <div className="sort">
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

      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Searching Spotify…</p>}
      {!loading && !error && query && !anyResults && (
        <p role="status">Nothing on Spotify matched “{query}”.</p>
      )}
      {!query && !loading && (
        <p className="muted">
          Search the Spotify catalogue. Filters and sorting apply to what is already here, so changing
          them does not ask Spotify again.
        </p>
      )}

      {section(
        "tracks",
        <TrackList
          tracks={sorted.tracks}
          currentUri={currentUri}
          onPlay={(list, startUri) => onPlayTracks(uris(list), startUri)}
        />,
      )}

      {section(
        "artists",
        <div className="cards">
          {sorted.artists.map((artist) => (
            <article className="card" key={artist.id}>
              <button className="card-open" onClick={() => onOpen({ name: "artist", id: artist.id })}>
                {artist.image ? <img src={artist.image} alt="" /> : <span className="card-blank" />}
                <strong>{artist.name}</strong>
                <small>
                  Artist
                  {typeof artist.popularity === "number" ? ` · popularity ${artist.popularity}` : ""}
                </small>
              </button>
              <button className="key small" onClick={() => onPlayContext(artist.uri)}>
                Play
              </button>
            </article>
          ))}
        </div>,
      )}

      {section(
        "albums",
        <div className="cards">
          {sorted.albums.map((album) => (
            <article className="card" key={album.id}>
              <button className="card-open" onClick={() => onOpen({ name: "album", id: album.id })}>
                {album.image ? <img src={album.image} alt="" /> : <span className="card-blank" />}
                <strong>{album.name}</strong>
                <small>
                  {album.artists}
                  {formatRelease(album.releaseDate, album.releasePrecision)
                    ? ` · ${formatRelease(album.releaseDate, album.releasePrecision)}`
                    : ""}
                  {album.albumType ? ` · ${album.albumType}` : ""}
                </small>
              </button>
              <button className="key small" onClick={() => onPlayContext(album.uri)}>
                Play
              </button>
            </article>
          ))}
        </div>,
      )}

      {section(
        "playlists",
        <div className="cards">
          {sorted.playlists.map((playlist) => (
            <article className="card" key={playlist.id}>
              <button
                className="card-open"
                onClick={() => onOpen({ name: "playlist", id: playlist.id })}
              >
                {playlist.image ? <img src={playlist.image} alt="" /> : <span className="card-blank" />}
                <strong>{playlist.name}</strong>
                <small>
                  {playlist.owner ? `By ${playlist.owner}` : "Playlist"}
                  {typeof playlist.trackCount === "number" ? ` · ${plural(playlist.trackCount, "track")}` : ""}
                </small>
              </button>
              <button className="key small" onClick={() => onPlayContext(playlist.uri)}>
                Play
              </button>
            </article>
          ))}
        </div>,
      )}

      {filter !== "all" && sorted[filter].length > 0 && !done[filter] && (
        <button className="key" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      )}
      {filter !== "all" && done[filter] && sorted[filter].length > 0 && (
        <p className="muted" role="status">
          That is everything Spotify returned for this search.
        </p>
      )}
    </section>
  );
}
