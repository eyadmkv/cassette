import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Catalog } from "./lib/spotify/catalog";
import type { Album, Playlist } from "./lib/spotify/types";
import type { Track } from "./lib/playback";
import { useSavedAlbumIndex } from "./lib/saved-album-index";
import { Artwork } from "./Artwork";
import type { Route } from "./App";
import { Shelf, type ShelfItem } from "./Shelf";
import { ConnectionNotice } from "./ConnectionNotice";
import { pageFailure } from "./lib/page-failure";
import { Crate } from "./Crate";
import { buildCrate, type CrateOrder } from "./lib/crate";
import { clearCrateFront, readCrateFront, writeCrateFront } from "./lib/crate-front";
import { crateRun } from "./lib/crate-layout";
import { TopTape } from "./TopTape";
import { tapeCount } from "./lib/tape-count";
import { LikedDetail } from "./LikedDetail";
import { sampleCoverPalette } from "./lib/spine-art";
import type { Palette } from "./lib/palette";
import { SpineArt } from "./SpineArt";

/** The four sections of the library, in the order the tabs are read. */
export type LibraryTab = "Playlists" | "Albums" | "Artists" | "Liked";
import { TrackList } from "./TrackList";
import "./album.css";
import { formatRelease, plural } from "./lib/format";
import { appendLetterIndex } from "./lib/shelf-index";
import { sortShelfAlbums } from "./lib/shelf-order";
import { mixtapeItem } from "./lib/mixtape";
import { artworkUrl, useLocalLibrary } from "./lib/local/library";
import { readAlbumTracks } from "./lib/local/client";
import type { LocalTrack } from "./lib/local/types";
import { toLocalId } from "./lib/local/engine";
import { AlbumJCard } from "./AlbumJCard";
import { recordPrint } from "./lib/record-print";
import { albumSpineLines, localCopies, splitMerged } from "./lib/local/shelf";
import { groupAlbumSides } from "./lib/album-sides";
import type { ShelfOrder, ShelfSettings } from "./lib/shelf-settings";
import {
  addPage,
  emptyCollection,
  type CollectionPage,
  type CollectionState,
} from "./lib/collection";

type Load<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "error"; message: string };


/** Load once per key, and drop the answer if the key changed while in flight. */
function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>): Load<T> {
  const [result, setResult] = useState<{ key: string; value: Load<T> }>({
    key,
    value: { state: "loading" },
  });
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setResult({ key, value: { state: "loading" } });
    load(controller.signal).then(
      (data) => live && setResult({ key, value: { state: "ready", data } }),
      (error: Error) => {
        if (live && !controller.signal.aborted) {
          setResult({ key, value: { state: "error", message: error.message } });
        }

      },
    );
    return () => {
      live = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return result.key === key ? result.value : { state: "loading" };
}

type Cursor = number | string;

/**
 * A collection that never answers is not a page that is still loading: the reader is stuck on it
 * with no way forward. After this long, say so and offer a retry.
 */
const COLLECTION_TIMEOUT_MS = 12_000;
export const COLLECTION_TIMEOUT_MESSAGE = "This list could not be loaded.";

type PagedLoad<T extends { id: string }, C extends Cursor = number> = {
  key: string;
  state: "loading" | "ready" | "error";

  data: CollectionState<T, C>;
  loadingMore: boolean;
  message?: string;
  /** The load failed because of the connection, which has its own screen state. */
  connection: boolean;
  loadMore: () => Promise<void>;
  retry: () => void;
};

/** Load a collection one page at a time and ignore answers for a route we left. */
function usePagedLoad<T extends { id: string }, C extends Cursor = number>(
  key: string,
  loader: (cursor: C | undefined, signal: AbortSignal) => Promise<CollectionPage<T, C>>,
  { keepRepeats = false } = {},
): PagedLoad<T, C> {
  type Result = Omit<PagedLoad<T, C>, "loadMore" | "retry">;
  const initial: Result = {
    key,

    state: "loading",
    data: emptyCollection<T, C>(),
    loadingMore: false,
    connection: false,
  };
  const [result, setResult] = useState<Result>(initial);
  const [retryRevision, setRetryRevision] = useState(0);
  const resultRef = useRef(result);
  const generation = useRef(0);
  const requestActive = useRef(false);
  const activeController = useRef<AbortController | null>(null);

  const commit = (next: Result) => {
    resultRef.current = next;
    setResult(next);
  };


  useEffect(() => {
    const request = ++generation.current;
    const controller = new AbortController();
    activeController.current = controller;
    requestActive.current = false;
    const loading: Result = {
      key,
      state: "loading",
      data: emptyCollection<T, C>(),
      loadingMore: false,
      connection: false,
    };
    resultRef.current = loading;
    setResult(loading);

    const slow = window.setTimeout(() => {
      if (request !== generation.current) return;
      controller.abort();
      commit({
        key,
        state: "error",
        data: emptyCollection<T, C>(),
        loadingMore: false,
        message: COLLECTION_TIMEOUT_MESSAGE,
        connection: false,
      });
    }, COLLECTION_TIMEOUT_MS);

    void loader(undefined, controller.signal).then(
      (page) => {

        window.clearTimeout(slow);
        if (request !== generation.current) return;
        commit({
          key,
          state: "ready",
          data: addPage(emptyCollection<T, C>(), page, undefined, { keepRepeats }),
          loadingMore: false,
          connection: false,
        });
      },
      (error: unknown) => {
        window.clearTimeout(slow);
        if (request !== generation.current || controller.signal.aborted) return;
        commit({
          key,
          state: "error",
          data: emptyCollection<T, C>(),
          loadingMore: false,
          ...pageFailure(error),
        });
      },
    );

    return () => {
      window.clearTimeout(slow);
      if (generation.current === request) generation.current += 1;
      activeController.current?.abort();
      activeController.current = null;
    };
    // The loader is tied to this key, as in useLoad above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, retryRevision]);

  const loadMore = async () => {
    const current = resultRef.current;
    if (

      current.key !== key ||
      current.state !== "ready" ||
      current.loadingMore ||
      current.data.next === null ||
      requestActive.current
    ) {
      return;
    }
    const cursor = current.data.next;

    const request = generation.current;
    const controller = new AbortController();
    activeController.current?.abort();
    activeController.current = controller;
    requestActive.current = true;
    commit({ ...current, loadingMore: true, message: undefined });


    try {
      const page = await loader(cursor, controller.signal);
      if (request !== generation.current || resultRef.current.key !== key) return;
      const latest = resultRef.current;
      commit({
        ...latest,
        state: "ready",
        data: addPage(latest.data, page, cursor, { keepRepeats }),
        loadingMore: false,
        message: undefined,
        connection: false,
      });
    } catch (error) {
      if (
        request !== generation.current ||
        resultRef.current.key !== key ||

        controller.signal.aborted
      ) {
        return;
      }
      const latest = resultRef.current;
      commit({
        ...latest,
        loadingMore: false,
        ...pageFailure(error, "Could not load more items."),
      });
    } finally {
      if (request === generation.current) requestActive.current = false;
      if (activeController.current === controller) activeController.current = null;
    }
  };


  const retry = () => setRetryRevision((revision) => revision + 1);

  if (result.key !== key) {
    return {
      key,
      state: "loading",
      data: emptyCollection<T, C>(),
      loadingMore: false,
      connection: false,
      loadMore,
      retry,
    };
  }
  return { ...result, loadMore, retry };
}

function PageError<T extends { id: string }, C extends Cursor>({
  loaded,
  onOpenSettings,
}: {
  loaded: PagedLoad<T, C>;
  onOpenSettings?: () => void;
}) {
  // A lapsed or revoked token is not "something went wrong": the screen has one thing to offer.
  if (loaded.connection && onOpenSettings) {
    return <ConnectionNotice message={loaded.message} onOpenSettings={onOpenSettings} />;
  }
  return (
    <div className="muted">
      <p role="alert">{loaded.message ?? "Could not load this collection."}</p>
      <button className="key" onClick={loaded.retry}>
        Retry
      </button>
    </div>
  );
}

function PageControls<T extends { id: string }, C extends Cursor>({
  loaded,
  label,
}: {
  loaded: PagedLoad<T, C>;
  label: string;

}) {
  if (loaded.state !== "ready") return null;
  const { items, total, next } = loaded.data;
  if (!items.length && next === null) return null;
  // Rows Spotify counts but did not send, or sent in a form that cannot be shown.
  const missing = next === null && total !== undefined ? total - items.length : 0;
  return (
    <div className="muted">
      <p>
        {total === undefined || total < items.length
          ? `${items.length} ${label} loaded.`
          : `Showing ${items.length} of ${total} ${label}.`}
      </p>
      {loaded.message && <p role="alert">{loaded.message}</p>}
      {next === null ? (
        <p role="status">

          End of list.{missing > 0 ? ` The other ${missing} could not be shown.` : ""}
        </p>
      ) : (
        <button
          className="key"
          disabled={loaded.loadingMore}
          onClick={() => void loaded.loadMore()}
        >
          {loaded.loadingMore ? "Loading…" : loaded.message ? "Retry" : "Load more"}
        </button>
      )}
    </div>
  );
}

/**
 * The album's artists as something you can walk to. Spotify sends the names joined into one
 * string and the ids as a separate list; they are only paired when the counts agree, because a
 * name with a comma in it (Earth, Wind & Fire) would otherwise be split into two links that go
 * to the wrong artist. Nothing pairs, nothing links: the name is then printed as plain text.
 */
export function artistCredits(album: { artists: string; artistIds?: string[] }): { id: string; name: string }[] | null {
  const ids = album.artistIds ?? [];
  if (!ids.length) return null;
  const names = album.artists.split(", ").filter(Boolean);
  if (names.length !== ids.length) return null;
  return ids.map((id, index) => ({ id, name: names[index] }));
}

/** An empty first page is only an empty collection when nothing follows it. */

const isEmpty = (data: { items: unknown[]; next: Cursor | null }) => !data.items.length && data.next === null;

export function Card({
  image,
  title,
  subtitle,
  onOpen,
  onPlay,
}: {
  image?: string;
  title: string;
  subtitle: string;
  onOpen: () => void;
  onPlay?: () => void;
}) {
  return (

    <article className="card">
      <button className="card-open" onClick={onOpen}>
        <Artwork src={image} fallback={<span className="card-blank" />} />
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </button>
      {onPlay && (
        <button className="key small" onClick={onPlay}>
          Play
        </button>
      )}
    </article>
  );
}

/**
 * The Library tab someone left. The shell keys the whole view by route (App.tsx), so a detail
 * page unmounts the Library and it mounts again on the way back; without this, Back from a
 * record pulled out of the Artists crate always landed on the Albums shelf. It is remembered
 * for the run, not across launches, and the tab passed in by a route restore still wins.
 */
let lastLibraryTab: LibraryTab = "Albums";

export function Browse({

  route,
  catalog,
  currentUri,
  canGoBack,
  onBack,
  onOpen,
  onPlayTracks,
  onPlayContext,
  onQueue,
  onRememberLocalTracks,
  onShelfTrack,
  shelfSettings,
  onUnavailable,
  initialTab,
  canModifyLibrary = false,
}: {
  route: Route;
  catalog: Catalog;
  /** A detail page whose id no longer loads, so the caller can stop restoring it. */
  onUnavailable?: () => void;
  currentUri?: string;
  canGoBack: boolean;
  onBack: () => void;
  onOpen: (route: Route) => void;

  onPlayTracks: (uris: string[], startUri?: string) => void;
  onPlayContext: (uri: string) => void;
  onQueue: (uri: string) => void;
  /** What the scan knows about these files, so a pulled local tape prints its names at once. */
  onRememberLocalTracks: (tracks: LocalTrack[]) => void;
  onShelfTrack?: (item: ShelfItem) => void;
  shelfSettings: ShelfSettings;
  /** The tab the library opens on, so a route restore can bring someone back where they were. */
  initialTab?: LibraryTab;
  /** Whether this grant can change what is saved. False draws a heart it cannot press. */
  canModifyLibrary?: boolean;
}) {
  const [tab, setTab] = useState<LibraryTab>(initialTab ?? lastLibraryTab);

  if (route.name === "explore") {
    return (
      <section className="page">
        <h1>Explore</h1>
        <ExploreSection title="Your heavy rotation" catalog={catalog} loader={(signal) => catalog.topTracks(0, signal)} currentUri={currentUri} onPlayTracks={onPlayTracks} />
        <ExploreSection title="Recently played" catalog={catalog} loader={(signal) => catalog.recentlyPlayed(signal)} currentUri={currentUri} onPlayTracks={onPlayTracks} />
      </section>
    );
  }


  const shared: DetailProps = {
    catalog,
    currentUri,
    canGoBack,
    onUnavailable,
    onBack,
    onOpen,
    onPlayTracks,
    onPlayContext,
    onQueue,
    onRememberLocalTracks,
  };
  if (route.name === "album" && route.local) return <LocalAlbumView albumKey={route.id} {...shared} />;
  if (route.name === "album") return <AlbumView id={route.id} {...shared} />;
  if (route.name === "artist") return <ArtistView id={route.id} {...shared} />;
  if (route.name === "playlist") return <PlaylistView id={route.id} {...shared} />;

  return (
    // Any tab that puts a rack on the page needs the shelf page's height chain: the wall scrolls
    // inside a page that is exactly the window's height, and a plain `.page` lets it grow instead,
    // so the list runs off the bottom with nothing to scroll it. Playlists had the same rack as
    // Albums and was the tab that showed it.
    <section className={tab === "Albums" || tab === "Playlists" ? "page shelf-page" : "page"}>

      <h1>Library</h1>
      <div className="tabs" role="tablist" aria-label="Library section">
        {(["Playlists", "Albums", "Artists", "Liked"] as const).map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            aria-pressed={tab === name}
            onClick={() => {
              lastLibraryTab = name;
              setTab(name);
            }}
          >
            {name === "Liked" ? "Liked songs" : name}
          </button>
        ))}
      </div>
      {tab === "Playlists" && <PlaylistShelf catalog={catalog} onOpen={onOpen} onPlayContext={onPlayContext} shelfSettings={shelfSettings} />}
      {tab === "Albums" && <AlbumShelf catalog={catalog} onOpen={onOpen} onPlayContext={onPlayContext} onShelfTrack={onShelfTrack} shelfSettings={shelfSettings} />}

      {tab === "Artists" && <ArtistCrate catalog={catalog} onOpen={onOpen} />}
      {tab === "Liked" && (
        <LikedTracks
          catalog={catalog}
          currentUri={currentUri}
          onOpen={onOpen}
          onPlayTracks={onPlayTracks}
          onQueue={onQueue}
          canModifyLibrary={canModifyLibrary}
        />
      )}
    </section>
  );
}

function ExploreSection({
  title,
  catalog,
  loader,
  currentUri,
  onPlayTracks,
}: {
  title: string;

  catalog: Catalog;
  loader: (signal: AbortSignal) => Promise<{ items: Track[] }>;
  currentUri?: string;
  onPlayTracks: (uris: string[], startUri?: string) => void;
}) {
  const loaded = useLoad(title + catalog.constructor.name, (signal) => loader(signal));
  return (
    <>
      <h2>{title}</h2>
      {loaded.state === "loading" && <p role="status">Loading…</p>}
      {loaded.state === "error" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "ready" && (
        <TrackList
          tracks={loaded.data.items}
          currentUri={currentUri}
          onPlay={(tracks, startUri) => onPlayTracks(tracks.map((t) => t.id), startUri)}

        />
      )}
    </>
  );
}

/** How many pages of playlists one visit reads before it settles for what it already has. */
const PLAYLIST_SCAN_MAX_PAGES = 40;

/**
 * Every playlist, page by page. A rack lays out the whole collection at once, so unlike a card
 * grid it cannot stop at the first page.
 */
async function readAllPlaylists(catalog: Catalog, signal: AbortSignal): Promise<Playlist[]> {
  let collection = emptyCollection<Playlist>();
  let offset = 0;
  for (let page = 0; page < PLAYLIST_SCAN_MAX_PAGES; page += 1) {
    const answer = await catalog.playlists(offset, signal);
    collection = addPage(collection, answer, offset);
    if (collection.next === null) break;
    offset = collection.next;
  }
  return collection.items;
}

/** Playlists stand on the shelf as mixtapes: a paper label, the name and the track count, no cover. */
function PlaylistShelf({
  catalog,
  onOpen,
  onPlayContext,
  shelfSettings,
}: {
  catalog: Catalog;
  onOpen: (route: Route) => void;
  onPlayContext: (uri: string) => void;
  shelfSettings: ShelfSettings;
}) {
  const loaded = useLoad("library:playlists:all", (signal) => readAllPlaylists(catalog, signal));

  if (loaded.state === "loading") return <p role="status">Loading your playlists…</p>;
  if (loaded.state === "error") return <p role="alert">{loaded.message}</p>;
  if (!loaded.data.length) return <p>No playlists yet.</p>;

  const items = loaded.data.map(mixtapeItem);
  return (
    <Shelf
      label="Playlists"
      items={items}
      letterRail={false}
      letterIndex={{}}
      letterIndexStatus="complete"
      playOnPull={shelfSettings.playOnPull}
      onPlay={onPlayContext}
      onOpen={(item) => onOpen({ name: "playlist", id: item.id })}
      openDeck={() => onOpen({ name: "now" })}
    />
  );
}

/**
 * One run, one sort.
 *
 * A local tape is the same object as any other, so it stands in the run by its own name rather
 * than in a block after it. The two orders that are not by name — recently played, and the order
 * the albums were added in — have no name position to hold, so there the local tapes follow the
 * run instead of being filed into a sequence that is not alphabetical.
 */
function interleave(albums: ShelfItem[], local: ShelfItem[], order: ShelfOrder): ShelfItem[] {
  if (!local.length) return albums;
  if (order !== "artist-a-z") return [...albums, ...local];
  const combined = [...albums, ...local];
  return combined.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }));
}

function AlbumShelf({
  catalog,
  onOpen,
  onPlayContext,
  onShelfTrack,
  shelfSettings,
}: {
  catalog: Catalog;
  onOpen: (route: Route) => void;
  onPlayContext: (uri: string) => void;
  onShelfTrack?: (item: ShelfItem) => void;
  shelfSettings: ShelfSettings;
}) {
  const index = useSavedAlbumIndex(catalog);
  // Asked for before any early return: a hook cannot sit behind one.
  const local = useLocalLibrary();
  const recent = useLoad<{ items: Track[] }>(
    `library:recently-played:${shelfSettings.shelfOrder}`,
    (signal) => shelfSettings.shelfOrder === "recently-played"
      ? catalog.recentlyPlayed(signal)
      : Promise.resolve({ items: [] }),
  );
  if (index.status === "loading" && !index.items.length) return <p role="status">Loading your albums…</p>;
  if (!index.items.length && index.status === "complete") return <p>No saved albums yet.</p>;
  if (!index.items.length && index.status === "partial") {
    if (index.connection) {
      return <ConnectionNotice message={index.message} onOpenSettings={() => onOpen({ name: "settings" })} />;
    }
    return (
      <div className="muted">
        <p role="alert">{index.message ?? "The saved-album index is partial."}</p>
        <button className="key small" onClick={index.resume}>Resume index</button>
      </div>
    );
  }

  const orderedAlbums = sortShelfAlbums(
    index.items,
    shelfSettings.shelfOrder,
    recent.state === "ready" ? recent.data.items : [],
  );
  // One album is one tape: a local album with the same artist and album as a Spotify one joins
  // that tape rather than standing beside it, and the page says how many tracks are on this
  // computer. A folder tape is its own object, because a folder is not a release anybody pressed.
  const { own, merged } = splitMerged(
    local.albums,
    orderedAlbums.map((album) => ({ id: album.id, name: album.name, artists: album.artists })),
  );
  const items: ShelfItem[] = orderedAlbums.map((album: Album) => ({
    id: album.id,
    name: album.name,
    by: album.artists,
    image: album.image,
    spineImage: album.spineImage,
    uri: album.uri,
    trackCount: album.totalTracks,
    onThisComputer: merged.get(album.id)?.tracks,
  }));
  const localItems: ShelfItem[] = own.map((album) => {
    const lines = albumSpineLines(album);
    return {
      id: album.albumKey,
      name: lines.title,
      by: lines.sub,
      image: artworkUrl(album.artwork),
      trackCount: album.tracks,
      // A hand-cut insert and a blank card are different objects; the face says which this is.
      face: album.artwork ? "art" : "blank",
      source: "local",
      // The name was written by a person, so it is set at 600 rather than printed at 800.
      written: true,
      // A home recording carries no factory print; a multi-disc album says which disc it opens on.
      side: lines.side,
    };
  });

  return (
    <>
      {shelfSettings.shelfOrder === "recently-played" && recent.state === "loading" && (
        <p className="fine" role="status">Loading recent listening history for the shelf order…</p>
      )}
      {shelfSettings.shelfOrder === "recently-played" && recent.state === "error" && (
        <p className="fine" role="status">Recent listening history is unavailable. Albums not in the history keep their saved order.</p>
      )}
      <Shelf
        label="Saved albums"
        items={interleave(items, localItems, shelfSettings.shelfOrder)}
        totalItems={(index.total ?? 0) + localItems.length}
        letterIndex={appendLetterIndex({}, interleave(items, localItems, shelfSettings.shelfOrder), 0)}
        letterIndexStatus={index.status}
        letterIndexMessage={index.message}
        resumeLetterIndex={index.resume}
        canResumeLetterIndex={index.next !== null}
        labelIntensity={shelfSettings.labelIntensity}
        playOnPull={shelfSettings.playOnPull}
        rememberPosition={shelfSettings.rememberPosition}
        onPlay={onPlayContext}
        onPlayItem={onShelfTrack}
        onOpen={(item) => onOpen({ name: "album", id: item.id, local: item.source === "local" })}
        openDeck={() => onOpen({ name: "now" })}
      />
    </>
  );
}

/**
 * The Artists tab is a crate of records, not a grid of artist cards: the artists in someone's
 * saved albums, filed by letter, standing spine out with the front record showing its art.
 */
function ArtistCrate({ catalog, onOpen }: { catalog: Catalog; onOpen: (route: Route) => void }) {
  const loaded = usePagedLoad("library:artist-crate", (offset, signal) => catalog.savedAlbums(offset, signal));
  // What the crate was showing when it was last on screen. Opening a record takes the crate off
  // the page and its own state with it, so the front is remembered outside the component: by
  // identity, because filing the crate differently moves every index.
  const [remembered] = useState(() => readCrateFront());
  const [order, setOrder] = useState<CrateOrder>(remembered?.order ?? "artist");
  const [front, setFront] = useState(0);
  const [frontKey, setFrontKey] = useState<string | null>(remembered?.key ?? null);
  // The crate keeps its box, its caption block and its band in all four states, so the page
  // never jumps between them; only what stands inside the box changes.
  if (loaded.state === "error") {
    return <Crate crate={{ items: [], letters: {}, unfiled: 0 }} failed onRetry={() => void loaded.retry()} />;
  }
  if (loaded.state === "loading") {
    return <Crate crate={{ items: [], letters: {}, unfiled: 0 }} loading />;
  }
  const crate = buildCrate(loaded.data.items, order);
  const run = crateRun(crate);
  const held = frontKey ? run.findIndex((item) => item.key === frontKey) : -1;
  return (
    <>
      {/* Two orders, because the data supports two. Nothing records a last-played time, so
          "recently played" would be a control over data that does not exist. */}
      <div className="crate-toolbar">
        <CrateSort
          order={order}
          onChange={(next) => {
            if (next === order) return;
            setOrder(next);
            // Re-filing is not the same event as leaving the crate and coming back. The
            // remembered front is a position in the filing it was stored with, so it says nothing
            // about the new arrangement: a person asking to see the crate filed differently is
            // asking to see it arranged, and the front of a new arrangement is its first record.
            // Leaving a record and returning still lands where you were, which is what the memory
            // is for.
            setFront(0);
            setFrontKey(null);
            clearCrateFront();
          }}
        />
      </div>
      <Crate
        crate={crate}
        front={frontKey ? (held >= 0 ? held : 0) : front}
        onFrontChange={(index) => {
          setFront(index);
          const key = run[index]?.key ?? null;
          setFrontKey(key);
          if (key) writeCrateFront({ order, key });
        }}
        railOff={order === "records"}
        onPull={(album, index) => {
          // A record pulled out of the crate opens the artist it is filed under: the artist page
          // is where that artist's records stand in a tray.
          const item = run[index];
          if (item?.kind === "artist" && item.artistId) onOpen({ name: "artist", id: item.artistId });
          else onOpen({ name: "album", id: album.id });
        }}
      />
      {loaded.data.next ? <PageControls loaded={loaded} label="records" /> : null}
    </>
  );
}


/** The two orders the crate can be filed in, in the order the menu lists them. */
const CRATE_ORDERS: ReadonlyArray<{ value: CrateOrder; label: string }> = [
  { value: "artist", label: "Artist (A-Z, then #)" },
  { value: "records", label: "Most records" },
];

/**
 * The sort control is the app's own listbox, not a native select: the browser's dropdown lands in
 * the middle of a wooden crate wearing the operating system's clothes, and it cannot be sized or
 * coloured to sit in this page. Up/Down walk the open menu, Enter commits, Escape closes without
 * changing anything, and a press outside closes it.
 */
function CrateSort({ order, onChange }: { order: CrateOrder; onChange: (order: CrateOrder) => void }) {
  const [open, setOpen] = useState(false);
  const at = CRATE_ORDERS.findIndex((option) => option.value === order);
  const [active, setActive] = useState(at);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const current = CRATE_ORDERS[at] ?? CRATE_ORDERS[0];

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const openMenu = () => {
    setActive(at);
    setOpen(true);
  };

  const commit = (value: CrateOrder) => {
    onChange(value);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        openMenu();
        event.preventDefault();
      }
      return;
    }
    if (event.key === "ArrowDown") setActive((index) => Math.min(CRATE_ORDERS.length - 1, index + 1));
    else if (event.key === "ArrowUp") setActive((index) => Math.max(0, index - 1));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(CRATE_ORDERS.length - 1);
    else if (event.key === "Enter" || event.key === " ") commit(CRATE_ORDERS[active].value);
    else if (event.key === "Escape") {
      // Escape leaves the filing as it was: nothing is committed until Enter or a click.
      setOpen(false);
      button.current?.focus();
    } else if (event.key === "Tab") setOpen(false);
    else return;
    event.preventDefault();
  };

  return (
    <div className="crate-sort" ref={wrap} onKeyDown={onKeyDown}>
      <button
        type="button"
        ref={button}
        className="crate-sort-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-activedescendant={open ? `crate-sort-${CRATE_ORDERS[active].value}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        <span className="crate-sort-label">{current.label}</span>
        <svg className="crate-sort-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6.25 8 10.25 12 6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open ? (
        <ul className="crate-sort-menu" role="listbox" aria-label="Sort artists">
          {CRATE_ORDERS.map((option, index) => (
            <li
              key={option.value}
              id={`crate-sort-${option.value}`}
              role="option"
              aria-selected={option.value === order}
              className={index === active ? "is-active" : undefined}
              onPointerEnter={() => setActive(index)}
              onClick={() => commit(option.value)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LikedTracks({
  catalog,

  currentUri,
  onOpen,
  onPlayTracks,
  onQueue,
  canModifyLibrary,
}: {
  catalog: Catalog;
  currentUri?: string;
  onOpen: (route: Route) => void;
  onPlayTracks: (uris: string[], startUri?: string) => void;
  onQueue: (uri: string) => void;
  canModifyLibrary: boolean;
}) {
  const loaded = usePagedLoad("library:liked", (offset, signal) => catalog.likedTracks(offset, signal));
  // A song taken off this page leaves it, because this page is what is saved. The row goes as soon
  // as Spotify accepts; a refusal puts it back and says why, rather than leaving a list that
  // disagrees with the library.
  const [removed, setRemoved] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState<readonly string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  // The record the hand is on. The panel shows it and the tape takes its colours from it, so
  // the panel, the tape and the label all say the same record.
  const [hovered, setHovered] = useState<string | null>(null);
  const [palette, setPalette] = useState<Palette | null>(null);
  // The cover is read for one thing here: the colours of the hovered tape's shell. A 300px
  // cover answers that as well as the 640 does, and the 640 is the deck's copy, not this one's.
  const hoveredArt = hovered
    ? (() => {
      const song = loaded.data.items.find((entry) => entry.id === hovered);
      return song ? song.leadArtworkUrl ?? song.artworkUrl : undefined;
    })()
    : undefined;
  useEffect(() => {
    // Both ends of the shell come from the same cover. Passing the accent and leaving the deep
    // shade at the collection's gold is what made the hovered tape look like two tapes stacked.
    if (!hoveredArt) {
      setPalette(null);
      return;
    }
    const controller = new AbortController();
    let live = true;
    void sampleCoverPalette(hoveredArt, controller.signal).then((next) => {
      if (live) setPalette(next);
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [hoveredArt]);
  const toggleSave = (id: string, next: boolean) => {
    if (!canModifyLibrary || busy.includes(id)) return;
    setFailure(null);
    setBusy((current) => [...current, id]);
    const request = next ? catalog.saveTrack(id) : catalog.unsaveTrack(id);
    void request
      .then(
        () =>
          setRemoved((current) =>
            next ? current.filter((other) => other !== id) : [...current, id],
          ),
        (error: Error) => setFailure(error.message),
      )
      .finally(() => setBusy((current) => current.filter((other) => other !== id)));
  };
  // How far down the list the reader is. The tape's spools wind with this, not with a timer.
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const read = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);
  if (loaded.state === "loading") return <p role="status">Loading your saved songs…</p>;
  if (loaded.state === "error") return <PageError loaded={loaded} onOpenSettings={() => onOpen({ name: "settings" })} />;
  const songs = loaded.data.items.filter((song) => !removed.includes(song.id));
  // The tape's head gets the collection's real size and whether it is still partial, rather than
  // the loaded count dressed up as the whole thing.
  const tape = tapeCount(loaded.data, songs.length);
  const hoveredTrack = hovered ? (songs.find((song) => song.id === hovered) ?? null) : null;
  // The collection's card stands for all of it, so it shows the first few covers rather than one.
  const covers = songs
    .map((song) => song.artworkUrl)
    .filter((url): url is string => Boolean(url))
    .slice(0, 3);

  const similar = (() => {
    if (!hoveredTrack) return { heading: "", items: [] as Track[] };
    const artist = hoveredTrack.primaryArtist ?? hoveredTrack.artist;
    const byArtist = songs.filter(
      (song) => song.id !== hoveredTrack.id && (song.primaryArtist ?? song.artist) === artist,
    );
    if (byArtist.length) return { heading: `More from ${artist}`, items: byArtist.slice(0, 4) };
    const byAlbum = hoveredTrack.album
      ? songs.filter((song) => song.id !== hoveredTrack.id && song.album === hoveredTrack.album)
      : [];
    if (byAlbum.length) {
      return { heading: `More from ${hoveredTrack.album}`, items: byAlbum.slice(0, 4) };
    }
    return { heading: "", items: [] as Track[] };
  })();

  return (
    <>
      <TopTape
        count={tape.count}
        total={tape.total}
        more={tape.more}
        progress={progress}
        spinning={Boolean(currentUri && songs.some((song) => song.id === currentUri))}
        shell={palette?.accent}
        shellDeep={palette?.accentDeep}
        title={hoveredTrack?.title}
        subtitle={hoveredTrack?.artist}
      />
      {failure ? <p role="alert">{failure}</p> : null}
      {/* The panel and the list are one region: the pointer may cross from a row into the panel,
          and only leaving both closes it. No timer - a panel that lingers after you have left is
          its own kind of broken. Leaving while the keyboard is inside keeps it open as well. */}
      <div
        className="liked-panes"
        onMouseLeave={(event) => {
          if (event.currentTarget.contains(document.activeElement)) return;
          setHovered(null);
        }}
      >
        <LikedDetail
          track={hoveredTrack}
          covers={covers}
          loaded={songs.length}
          total={tape.total}
          more={tape.more}
          canModify={canModifyLibrary}
          onToggleSave={toggleSave}
          similar={similar.items}
          similarHeading={similar.heading}
        />
        <div className="liked-list">
          <TrackList
            tracks={songs}

            empty={loaded.data.next === null ? undefined : "Nothing to show yet. Load more."}
            currentUri={currentUri}
            onPlay={(tracks, startUri) => onPlayTracks(tracks.map((t) => t.id), startUri)}
            onQueue={onQueue}
            onHover={setHovered}
            like={{
              // Every song on this page is saved; that is what the page is.
              saved: (id) => !removed.includes(id),
              canModify: canModifyLibrary,
              onToggle: toggleSave,
            }}
          />
        </div>
      </div>
      <PageControls loaded={loaded} label="saved songs" />
    </>
  );
}

type DetailProps = {
  catalog: Catalog;
  currentUri?: string;
  canGoBack: boolean;
  onUnavailable?: () => void;
  onBack: () => void;
  onOpen: (route: Route) => void;

  onPlayTracks: (uris: string[], startUri?: string) => void;
  onPlayContext: (uri: string) => void;
  onQueue: (uri: string) => void;
  onRememberLocalTracks: (tracks: LocalTrack[]) => void;
};

/** The artist line on an album: each artist opens their page, or the plain name if it cannot. */
function ArtistCredit({
  artists,
  credits,
  onOpen,
}: {
  artists: string;
  credits: { id: string; name: string }[] | null;
  onOpen: (route: Route) => void;
}) {
  if (!credits) return <>{artists}</>;
  return (
    <>
      {credits.map((credit, index) => (
        <span key={credit.id}>
          {index > 0 ? ", " : ""}
          <button type="button" className="text" onClick={() => onOpen({ name: "artist", id: credit.id })}>
            {credit.name}
          </button>
        </span>
      ))}
    </>
  );
}

/**
 * The album page for something that lives on this computer.
 *
 * Same record, same sleeve, same printed notes: the sleeve is the cover when the files carried
 * one, and written paper when they did not. The J-card is gated on both halves, so a local album
 * with artwork shows its cover and never the blank card.
 */
function LocalAlbumView({
  albumKey,
  canGoBack,
  onBack,
  onOpen,
  onPlayTracks,
  onRememberLocalTracks,
}: DetailProps & { albumKey: string }) {
  const library = useLocalLibrary();
  const album = library.albums.find((held) => held.albumKey === albumKey);
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setTracks([]);
    setFailure(null);
    void readAlbumTracks(albumKey)
      .then((found) => {
        if (live) setTracks(found);
      })
      .catch((error: unknown) => {
        if (live) setFailure(error instanceof Error ? error.message : String(error));
      });
    return () => {
      live = false;
    };
  }, [albumKey]);

  const lines = album ? albumSpineLines(album) : { title: "This folder", sub: "", subIsPath: false };
  const cover = artworkUrl(album?.artwork);
  const print = recordPrint({
    totalTracks: tracks.length || album?.tracks,
    folder: album && !album.album.trim() ? lines.title : undefined,
  });
  const rows: Track[] = tracks.map((track) => ({
    // A local file's id is its path behind the local prefix, so the engine can tell it from a
    // Spotify URI and route it to this computer rather than to Spotify.
    id: toLocalId(track.path),
    title: track.title,
    artist: track.artist,
    album: album?.album || lines.title,
    albumId: track.albumKey,
    ...(track.discNumber === undefined ? {} : { discNumber: track.discNumber }),
    durationMs: track.durationMs,
    ...(track.artwork ? { artworkUrl: artworkUrl(track.artwork) } : {}),
    ...(track.lyrics ? { lyricsPath: track.lyrics } : {}),
  }));

  return (
    <section className="page record">
      <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} label={album?.albumArtist || undefined} />
      <div className="record-grid">
        <aside className="record-left">
          <div className="record-sleeve">
            {cover ? (
              <Artwork src={cover} fallback={<AlbumJCard name={lines.title} />} />
            ) : (
              <AlbumJCard name={lines.title} />
            )}
          </div>
          <div className="record-notes">
            <h2 dir="auto">{lines.title}</h2>
            {lines.sub && <p className="record-artist" dir="auto">{lines.sub}</p>}
            {print && <p className="record-print">{print}</p>}
          </div>
        </aside>
        <div className="record-body">
          <div className="record-side">
            {failure ? (
              <p role="alert">{failure}</p>
            ) : (
              <>
                <p className="fine">These files are on this computer, and they play from it.</p>
                <TrackList
                  tracks={rows}
                  onPlay={(_picked, startUri) => {
                    // The scan's names and durations reach the engine first, so the deck prints
                    // them the moment the tape lands rather than after the file is opened.
                    onRememberLocalTracks(tracks);
                    onPlayTracks(
                      rows.map((row) => row.id),
                      startUri,
                    );
                  }}
                  empty="This folder has no tracks Cassette can read."
                />
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function AlbumView({
  id,
  catalog,
  currentUri,
  canGoBack,
  onBack,
  onOpen,
  onPlayContext,
  onPlayTracks,
  onQueue,
  onUnavailable,
}: DetailProps & { id: string }) {
  // A failed album load can be tried again: the key carries the attempt, so a retry
  // is a fresh load rather than the same cached failure.
  const [attempt, setAttempt] = useState(0);
  const album = useLoad(`album:${id}:${attempt}`, (signal) => catalog.album(id, signal));
  // Asked before the early returns: the merge count is part of what the record says about itself.
  const local = useLocalLibrary();
  const tracks = usePagedLoad(`album-tracks:${id}`, (offset, signal) => catalog.albumTracks(id, offset, signal));
  const previousSide = useRef<string | null>(null);
  const [sideFlipping, setSideFlipping] = useState(false);
  const retryAlbum = useCallback(() => setAttempt((count) => count + 1), []);

  // A side marker must cover the whole album, so finish this album's track paging
  // before exposing side groups. This is one detail page, not a library-wide scan.
  useEffect(() => {
    if (tracks.state !== "ready" || tracks.data.next === null || tracks.loadingMore || tracks.message) return;
    void tracks.loadMore();
  }, [tracks]);

  const sideGroups = tracks.state === "ready" && tracks.data.next === null
    ? groupAlbumSides(tracks.data.items)
    : null;
  const playingSide = sideGroups?.find((side) => side.tracks.some((track) => track.id === currentUri));
  const activeSide = playingSide ?? sideGroups?.[0];

  useEffect(() => {
    previousSide.current = null;
    setSideFlipping(false);
  }, [id]);

  useEffect(() => {
    const current = playingSide?.label ?? null;
    const prior = previousSide.current;
    if (current === null) {
      previousSide.current = null;
      setSideFlipping(false);
      return;
    }
    previousSide.current = current;
    if (prior === null || prior === current) return;
    setSideFlipping(true);
    const timer = window.setTimeout(() => setSideFlipping(false), 440);
    return () => window.clearTimeout(timer);
  }, [id, playingSide?.label]);

  // A page that no longer exists must not be restored again on the next launch.
  const albumMissing = album.state === "ready" && album.data === null;
  useEffect(() => {
    if (albumMissing) onUnavailable?.();
  }, [albumMissing, onUnavailable]);

  const header = <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} label={album.state === "ready" ? album.data?.artists : undefined} />;

  // Nothing about the record is known yet, so the page shows the shape it will take
  // rather than a sentence on an empty screen.
  if (album.state === "loading") {
    return (
      <section className="page record">
        {header}
        <div className="record-grid">
          <aside className="record-left">
            <div className="record-sleeve">
              <span className="record-sleeve-blank" aria-hidden="true" />
            </div>
            <div className="record-notes">
              <p role="status" className="record-state-line">Loading the record…</p>
            </div>
          </aside>
          <div className="record-body" aria-hidden="true">
            <div className="record-side">
              <div className="record-skeleton"><span /><span /><span /><span /></div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // The album did not answer. That is a connection or a Spotify fault, not a missing
  // record, so it offers the one action that can change the outcome.
  if (album.state === "error") {
    return (
      <section className="page record">
        {header}
        <div className="record-state" role="alert">
          <h2>Cassette could not load this album.</h2>
          <p>{album.message || "Spotify did not answer."} The record is probably still there, so this is worth one more try.</p>
          <div className="record-state-actions">
            <button className="key" onClick={retryAlbum}>Try again</button>
          </div>
        </div>
      </section>
    );
  }

  const data = album.data;
  if (!data) {
    return (
      <section className="page record">
        {header}
        <div className="record-state">
          <h2>That album is not available.</h2>
          <p>Spotify has no album at this link. It may have been taken down, or the link may be for another region. Trying again will not bring it back.</p>
        </div>
      </section>
    );
  }

  const trackListIncomplete = tracks.data.next !== null;
  const indexingSides = trackListIncomplete && !tracks.message;
  const noTracks = tracks.state === "ready" && tracks.data.items.length === 0 && tracks.data.next === null;
  const playSide = (side: NonNullable<typeof sideGroups>[number]) => {
    const uris = side.tracks.map((track) => track.id);
    if (uris.length) onPlayTracks(uris, uris[0]);
  };

  return (
    <section className="page record">
      {header}
      <div className="record-grid">
        <aside className="record-left">
          <div className="record-sleeve">
            <button
              type="button"
              className={`album-cover-control${sideFlipping ? " is-flipping" : ""}`}
              aria-label={sideGroups ? "Play side A" : "Play album"}
              disabled={trackListIncomplete || noTracks}
              onClick={() => sideGroups ? playSide(sideGroups[0]) : onPlayContext(data.uri)}
            >
              <Artwork src={data.image} fallback={<span className="album-cover-placeholder" />} />
              <span className="album-cover-action-label">
                {noTracks ? "Nothing to play" : trackListIncomplete ? "Loading sides…" : sideGroups ? "Play side A" : "Play album"}
              </span>
            </button>
          </div>

          <div className="record-notes">
            <h2 dir="auto">{data.name}</h2>
            <p className="record-artist" dir="auto">
              <ArtistCredit artists={data.artists} credits={artistCredits(data)} onOpen={onOpen} />
            </p>
            <p className="record-print">
              {recordPrint({
                albumType: data.albumType,
                release: formatRelease(data.releaseDate, data.releasePrecision),
                totalTracks: data.totalTracks,
                onThisComputer: localCopies(local.albums, data.artists, data.name),
              })}
            </p>
          </div>

          {sideGroups && (
            <div className="record-sides album-side-markers" role="group" aria-label="Album sides">
              {sideGroups.map((side) => (
                <button
                  key={side.discNumber}
                  type="button"
                  className="album-side-marker"
                  aria-pressed={activeSide?.label === side.label}
                  aria-label={`Play side ${side.label}, disc ${side.discNumber}`}
                  onClick={() => playSide(side)}
                >
                  {side.label}
                </button>
              ))}
            </div>
          )}
          {trackListIncomplete && tracks.message && (
            <p className="fine">Load the remaining tracks to enable disc sides and side playback.</p>
          )}
        </aside>

        <div className="record-body">
          {tracks.state === "loading" && (
            <div className="record-side">
              <p role="status" className="record-state-line">Loading the tracks…</p>
              <div className="record-skeleton" aria-hidden="true"><span /><span /><span /><span /></div>
            </div>
          )}
          {tracks.state === "error" && (
            <div className="record-side">
              <h3 className="record-side-head"><span className="record-side-letter">The tracks did not load</span></h3>
              <p role="alert">{tracks.message ?? "Spotify did not answer."}</p>
              <p className="fine">The record is there; its track list is what failed. Try again, or open it later.</p>
              <div className="record-state-actions">
                <button className="key" onClick={tracks.retry}>Try again</button>
              </div>
            </div>
          )}
          {noTracks && (
            <div className="record-side">
              <h3 className="record-side-head"><span className="record-side-letter">No tracks</span></h3>
              <p>Spotify lists this album but sent nothing to play. That is on Spotify's side, not yours, and there is nothing here to start.</p>
            </div>
          )}
          {indexingSides && <p role="status">Loading the full track list to identify album sides…</p>}
          {!noTracks && sideGroups ? sideGroups.map((side) => {
            const currentSide = activeSide?.label === side.label;
            return (
              <section key={side.discNumber} className={`record-side${currentSide ? " is-current" : " is-recessed"}`}>
                <h3 className="record-side-head">
                  <span className="record-side-letter">Side {side.label}</span>
                  <span className="record-side-disc">Disc {side.discNumber}</span>
                </h3>
                <TrackList
                  tracks={side.tracks}
                  currentUri={currentUri}
                  hideArtist
                  label={(index) => `${side.label}${index + 1}`}
                  onPlay={(list, startUri) => onPlayTracks(list.map((track) => track.id), startUri)}
                  onQueue={onQueue}
                />
              </section>
            );
          }) : !indexingSides && tracks.state === "ready" && !noTracks && (
            <TrackList
              tracks={tracks.data.items}
              empty={tracks.data.next === null ? undefined : "Nothing to show yet. Load more."}
              currentUri={currentUri}
              hideArtist
              onPlay={(list, startUri) => onPlayTracks(list.map((track) => track.id), startUri)}
              onQueue={onQueue}
            />
          )}
          {tracks.data.next !== null ? (
            <button className="key" onClick={() => void tracks.loadMore()} disabled={tracks.loadingMore}>
              {tracks.loadingMore ? "Loading…" : "More tracks"}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ArtistView({ id, catalog, canGoBack, onBack, onOpen, onPlayContext, onUnavailable }: DetailProps & { id: string }) {
  const artist = useLoad(`artist:${id}`, (signal) => catalog.artist(id, signal));
  const albums = usePagedLoad(`artist-albums:${id}`, (offset, signal) => catalog.artistAlbums(id, offset, signal));
  const artistMissing = artist.state === "ready" && artist.data === null;
  useEffect(() => {
    if (artistMissing) onUnavailable?.();
  }, [artistMissing, onUnavailable]);

  // The band is the same height in every state, so Back never moves.
  if (artist.state === "loading" || albums.state === "loading") {
    return (
      <section className="page detail artist-page">
        <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} label="Artists" />
        <div className="artist-hero" aria-busy="true">
          <div className="skeleton artist-sleeve" />
          <div className="artist-hero-text">
            <div className="skeleton skeleton-bar" style={{ width: 200, height: 24 }} />
            <div className="skeleton skeleton-bar" style={{ width: 140, height: 16 }} />
          </div>
        </div>
        <p className="tray-label">Records</p>
        <div className="artist-tray" role="status">Loading the artist…</div>
      </section>
    );
  }
  if (artist.state === "error") {
    return (
      <section className="page detail artist-page">
        <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} label="Artists" />
        <div className="detail-card">
          <p role="alert">Couldn't open this artist</p>
          <p className="muted">{artist.message}</p>
          <button className="key" onClick={() => onOpen({ name: "library" })}>Back to artists</button>
        </div>
      </section>
    );
  }

  const data = artist.data;
  if (!data) {
    return (
      <section className="page detail artist-page">
        <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} label="Artists" />
        <div className="detail-card">
          <p>This artist isn't in the crate</p>
          <button className="key" onClick={() => onOpen({ name: "library" })}>Back to artists</button>
        </div>
      </section>
    );
  }

  const records = albums.data.items;
  return (
    <section className="page detail artist-page">
      <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} label="Artists" />
      <div className="artist-hero">
        <Artwork className="artist-sleeve" src={data.image} fallback={<div className="artist-sleeve is-empty" />} />
        <div className="artist-hero-text">
          <h2 dir="auto">{data.name}</h2>
          <p className="muted">{plural(records.length, "record")}</p>
          <button className="key primary" onClick={() => onPlayContext(data.uri)}>Play</button>
        </div>
      </div>
      <p className="tray-label">Records</p>
      <div className="artist-tray">
        {isEmpty(albums.data) ? <p className="muted">Nothing filed under this artist yet.</p> : null}
        {/* The artist's records are the same tapes as the Library's shelf, not a third pattern:
            one language for a record wherever the app shows one. */}
        {records.map((album) => (
          <div className="tray-tape" key={album.id}>
            <button
              type="button"
              className="spine"
              aria-label={`${album.name} by ${album.artists}`}
              onClick={() => onOpen({ name: "album", id: album.id })}
            >
              <span className="tape-face">
                <SpineArt url={album.image} title={album.name} artist={album.artists} />
              </span>
            </button>
          </div>
        ))}
      </div>
      {albums.data.next ? (
        <button className="key" onClick={() => void albums.loadMore()} disabled={albums.loadingMore}>
          {albums.loadingMore ? "Loading…" : "More records"}
        </button>
      ) : null}
    </section>
  );
}

function PlaylistView({ id, catalog, currentUri, canGoBack, onBack, onOpen, onPlayTracks, onPlayContext, onQueue, onUnavailable }: DetailProps & { id: string }) {
  const playlist = useLoad(`playlist:${id}`, (signal) => catalog.playlist(id, signal));
  const tracks = usePagedLoad(
    `playlist-tracks:${id}`,
    (offset, signal) => catalog.playlistTracks(id, offset, signal),
    { keepRepeats: true },

  );
  const playlistMissing = playlist.state === "ready" && playlist.data === null;
  useEffect(() => {
    if (playlistMissing) onUnavailable?.();
  }, [playlistMissing, onUnavailable]);

  if (playlist.state === "loading" || tracks.state === "loading") {
    return <Stranded canGoBack={canGoBack} onBack={onBack} onOpen={onOpen}><p role="status">Loading the playlist…</p></Stranded>;
  }
  if (playlist.state === "error") return <Stranded canGoBack={canGoBack} onBack={onBack} onOpen={onOpen}><p role="alert">{playlist.message}</p></Stranded>;
  if (tracks.state === "error") {
    return (
      <Stranded canGoBack={canGoBack} onBack={onBack} onOpen={onOpen}>
        <PageError loaded={tracks} onOpenSettings={() => onOpen({ name: "settings" })} />
      </Stranded>
    );
  }
  const data = playlist.data;
  if (!data) return <Stranded canGoBack={canGoBack} onBack={onBack} onOpen={onOpen}><p>That playlist is not available.</p></Stranded>;
  const shuffle = () => {
    const uris = tracks.data.items.map((track) => track.id);
    for (let i = uris.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [uris[i], uris[j]] = [uris[j], uris[i]];
    }
    if (uris.length) onPlayTracks(uris, uris[0]);
  };

  return (
    <section className="page detail">
      <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} />
      <div className="detail-grid">
        <aside>
          {/* A playlist without a cover has no sleeve at all, so a cover that fails leaves the same nothing. */}
          <Artwork src={data.image} />
          <h2 dir="auto">{data.name}</h2>
          <p className="muted">
            {[data.owner ? `By ${data.owner}` : undefined, data.trackCount ? plural(data.trackCount, "track") : undefined]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {data.description && <p className="description">{data.description}</p>}
          <div className="row">
            <button className="key primary" onClick={() => onPlayContext(data.uri)}>
              Play

            </button>
            <button className="key" disabled={!tracks.data.items.length} onClick={shuffle}>
              Shuffle loaded tracks
            </button>
          </div>
        </aside>
        <div>
          <TrackList
            tracks={tracks.data.items}
            empty={tracks.data.next === null ? undefined : "Nothing to show yet. Load more."}
            currentUri={currentUri}
            onPlay={(list, startUri) => onPlayTracks(list.map((t) => t.id), startUri)}
            onQueue={onQueue}
          />
          <PageControls loaded={tracks} label="tracks" />
        </div>

      </div>
    </section>
  );
}

function Stranded({
  canGoBack,
  onBack,
  onOpen,
  children,
}: {
  canGoBack: boolean;
  onBack: () => void;
  onOpen: (route: Route) => void;
  children: ReactNode;
}) {
  return (
    <section className="page">
      <Header canGoBack={canGoBack} onBack={onBack} onOpen={onOpen} />
      {children}
    </section>
  );
}

function Header({
  canGoBack,
  onBack,
  onOpen,
  label,
}: {
  canGoBack: boolean;
  onBack: () => void;
  onOpen: (route: Route) => void;
  label?: string;
}) {
  return (
    <div className="detail-head">
      {canGoBack ? (
        <button className="key small" onClick={onBack}>
          Back
        </button>
      ) : (
        // A page restored from the last run has no history behind it, and a disabled Back is a
        // page with no way out. Library is where an album, an artist and a playlist are all
        // reached from, so it is the way out of one that has nothing behind it.
        <button className="key small" onClick={() => onOpen({ name: "library" })}>
          Library
        </button>
      )}
      {label ? <span className="detail-head-label">{label}</span> : null}
    </div>
  );
}
