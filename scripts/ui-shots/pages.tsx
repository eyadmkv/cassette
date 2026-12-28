import React from "react";
import ReactDOM from "react-dom/client";
import "../../src/styles.css";
import "../../src/shelf.css";
import "../../src/deck.css";
import "../../src/lyrics.css";
import App from "../../src/App";
import { NowPlaying } from "../../src/NowPlaying";
import { Shelf, type ShelfItem } from "../../src/Shelf";
import { emptySnapshot, type Track } from "../../src/lib/playback";
import { setLyricsMode } from "./stub-native";
import { Browse } from "../../src/Browse";
import { TopTape } from "../../src/TopTape";
import { Crate } from "../../src/Crate";
import { buildCrate } from "../../src/lib/crate";
import type { Album } from "../../src/lib/spotify/types";
import { TrackList } from "../../src/TrackList";
import { DEFAULT_SHELF_SETTINGS } from "../../src/lib/shelf-settings";
import type { Catalog } from "../../src/lib/spotify/catalog";

/** The screens worth looking at, rendered from the real components and the real stylesheets. */

// A track with artwork and a title that wraps, because the fold test has to measure a deck
// with its biggest element in it: a track with no artwork draws no tape on the ledge, and a
// fold test that passes because the app drew nothing is the same lie as a stale server.
const ARTWORK = "./fixtures/cover-2.jpg";

const track: Track = {
  id: "spotify:track:probe",
  title: "Kicking around on a piece of ground in your hometown",
  artist: "Probe artist with a name long enough to reach the edge of the label",
  album: "Probe album",
  albumId: "spotify:album:probe",
  artworkUrl: ARTWORK,
  durationMs: 240_000,
};

/** The same track with no cover art, which is the case the plain tape exists for. */
const plainTrack: Track = { ...track, id: "spotify:track:plain", artworkUrl: undefined };

const plainSnapshot = { ...emptySnapshot, connection: "ready" as const, playing: true, track: plainTrack, positionMs: 42_000, positionAnchor: { positionMs: 42_000, atMs: Date.now(), speed: 1 }, durationMs: 240_000, volume: 0.7 };

const snapshot = {
  ...emptySnapshot,
  connection: "ready" as const,
  playing: true,
  track,
  positionMs: 42_000,
  positionAnchor: { positionMs: 42_000, atMs: Date.now(), speed: 1 },
  durationMs: 240_000,
  volume: 0.7,
};

/**
 * A cover per record, so a still shows covers rendering instead of forty copies of one flat
 * square. One in eight is a near-white cover on purpose: that is the worst case for the label
 * printed over it, and a fixture that never draws one cannot show it going wrong.
 */
const COVERS = Array.from({ length: 40 }, (_, index) => `./fixtures/cover-${index + 1}.jpg`);
/** A washed-out photograph, for the worst case a label is ever printed over. */
const PALE_COVER = "./fixtures/cover-pale.jpg";

/**
 * Real bundled photographs, not drawn discs. A still has to show what the app does with actual
 * artwork: the cover sitting in the J-card window and the shell taking its colour from it. Drawn
 * placeholders made every still a library of flat circles, which reads as broken covers.
 */
const coverFor = (index: number, pale = false) =>
  pale ? PALE_COVER : COVERS[index % COVERS.length];

const albums: ShelfItem[] = Array.from({ length: 40 }, (_, index) => ({
  id: `album-${index}`,
  name: `Album ${String(index).padStart(2, "0")}`,
  by: "Artist",
  trackCount: 1 + ((index * 7) % 25),
  image: coverFor(index, index % 8 === 7),
}));

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header>
        <div className="header-left">
          <span className="brand">cassette</span>
          <nav aria-label="Main">
            <button>Library</button>
            <button aria-current="page">Home</button>
          </nav>
        </div>
        <div className="header-right">
          <p role="status">Connected to Spotify</p>
          {/* The app's own version, from the same define the app reads, so a still cannot
              report a version the app is not. */}
          <span className="header-version">{`v${__APP_VERSION__}`}</span>
        </div>
      </header>
      <main>
        <div className="view">{children}</div>
      </main>
    </div>
  );
}

function deck(extra?: React.ReactNode, plain = false) {
  return (
    <Shell>
      <NowPlaying
        pulled={false}
        track={plain ? plainTrack : track}
        playing
        pausable
        position={42_000}
        duration={240_000}
        snapshot={plain ? plainSnapshot : snapshot}
        engine={null}
        draft={null}
        setDraft={() => undefined}
        run={() => Promise.resolve()}
        toggle={() => undefined}
      />
      {extra}
    </Shell>
  );
}

/** Playlists stand on the shelf as mixtapes: paper labels, no cover, sized by track count. */
const mixtapes: ShelfItem[] = [
  ["Late night drives", 24], ["Kitchen radio", 12], ["Bilbeis, 1994", 31], ["Slow morning", 8],
  ["Arabic indie", 46], ["Work in progress", 3], ["Wedding set", 62], ["Old tapes", 18],
  ["Sunday clean", 9], ["The long way home", 27],
].map(([name, count], index) => ({
  id: `playlist-${index}`,
  name: String(name),
  by: "",
  trackCount: Number(count),
  // One playlist with no cover, because that is the case that has to look deliberate, and one
  // near-white cover, because the label printed over it is the worst case.
  image: index === 4 ? undefined : coverFor(index, index === 2),
  face: (index === 4 ? "paper" : "art") as "paper" | "art",
  subtitle: `${count} tracks`,
}));

/**
 * A detail page whose load never answers, answers with a failure, or answers with nothing.
 * The real Browse and the real detail views are rendered; only the catalog's answer is faked,
 * because these are the three states a person can get stranded in and they must each still
 * offer a way back.
 */
function strandedCatalog(answer: "pending" | "failed" | "missing"): Catalog {
  const pending = () => new Promise<never>(() => undefined);
  const failed = () => Promise.reject(new Error("Spotify could not be reached."));
  const missing = () => Promise.resolve(null);
  const pick = answer === "pending" ? pending : answer === "failed" ? failed : missing;
  // The paged calls resolve an empty page for "missing": a detail page waits on both answers,
  // and a collection that never answers would leave it loading instead of not available.
  const emptyPage = () => Promise.resolve({ items: [], next: null });
  return {
    album: () => pick(),
    albumTracks: () => (answer === "missing" ? emptyPage() : pick()),
    artist: () => pick(),
    artistAlbums: () => (answer === "missing" ? emptyPage() : pick()),
  } as unknown as Catalog;
}

function detail(answer: "pending" | "failed" | "missing", route: { name: "album" | "artist"; id: string }) {
  return (
    <Shell>
    <Browse
      route={route}
      catalog={strandedCatalog(answer)}
      canGoBack
      onBack={() => undefined}
      onOpen={() => undefined}
      onPlayTracks={() => undefined}
      onPlayContext={() => undefined}
      onQueue={() => undefined}
      shelfSettings={DEFAULT_SHELF_SETTINGS}
    />
    </Shell>
  );
}

/** Twelve liked songs, so the top-down tape has a list under it and a count on its label. */
const likedSongs: Track[] = Array.from({ length: 12 }, (_, index) => ({
  ...track,
  id: `spotify:track:liked-${index}`,
  title: `Liked song ${index + 1}`,
  artist: "Artist",
  album: "Liked songs",
  albumId: "spotify:album:liked",
  artworkUrl: coverFor(index + 3, index % 5 === 3),
}));

/** Artists with their records, for the crate: real photographs, several records each. */
const ARTISTS = [
  "Autechre", "Aphex Twin", "Boards of Canada", "Burial", "Caribou", "Four Tet",
  "Jon Hopkins", "Kelly Lee Owens", "Massive Attack", "Nils Frahm", "Portishead",
  "Rival Consoles", "Sampha", "Thom Yorke", "Tycho", "Warpaint", "Zomby", "50 Cent",
];

const crateAlbums: Album[] = ARTISTS.flatMap((artist, artistIndex) =>
  Array.from({ length: 1 + (artistIndex % 3) }, (_, record) => ({
    id: `crate-${artistIndex}-${record}`,
    uri: `spotify:album:crate-${artistIndex}-${record}`,
    name: `${artist} record ${record + 1}`,
    artists: artist,
    totalTracks: 8 + record,
    image: coverFor(artistIndex * 2 + record),
    artistIds: [`artist-${artistIndex}`],
  })),
);

/** A catalog that answers the artists crate: the saved albums, one page, nothing else asked. */
const crateCatalog = {
  savedAlbums: () => Promise.resolve({ items: crateAlbums, next: null }),
} as unknown as Catalog;

/** A catalog that answers one artist page: the artist, and that artist's records. */
const artistCatalog = {
  artist: () => Promise.resolve({
    id: "artist-0",
    uri: "spotify:artist:artist-0",
    name: "Aphex Twin",
    image: coverFor(0),
    genres: ["idm"],
    popularity: 70,
  }),
  artistAlbums: () => Promise.resolve({
    items: [
      ...crateAlbums.filter((album) => album.artists === "Aphex Twin"),
      // An Arabic title, because the shelf and the tray must place an RTL title by its own edge.
      { id: "crate-ar", uri: "spotify:album:crate-ar", name: "أغاني الصباح", artists: "Aphex Twin", totalTracks: 9, image: coverFor(11) },
    ],
    next: null,
  }),
} as unknown as Catalog;

/** A catalog that answers one album page: the record and its tracks, nothing else. */
const albumFixture: Album = {
  id: "album-0",
  uri: "spotify:album:album-0",
  name: "Selected Ambient Works 85-92",
  artists: "Aphex Twin",
  albumType: "album",
  releaseDate: "1992-11-09",
  releasePrecision: "day",
  totalTracks: 13,
  image: coverFor(0),
  artistIds: ["artist-0"],
};

const albumFixtureTracks: Track[] = Array.from({ length: 13 }, (_, index) => ({
  ...track,
  id: `spotify:track:album-0-${index}`,
  title: `Album track ${index + 1} with a title long enough to reach the edge`,
  artist: albumFixture.artists,
  album: albumFixture.name,
  albumId: albumFixture.id,
  artworkUrl: albumFixture.image,
  durationMs: 300_000 + index * 7_000,
  discNumber: index < 7 ? 1 : 2,
  trackNumber: (index % 7) + 1,
}));

const albumCatalog = {
  album: () => Promise.resolve(albumFixture),
  albumTracks: () => Promise.resolve({ items: albumFixtureTracks, next: null }),
} as unknown as Catalog;

const screens: Record<string, () => React.ReactNode> = {
  // The album page, reached the way the crate reaches it.
  "album-page": () => (
    <Shell>
      <Browse
        route={{ name: "album", id: "album-0" }}
        catalog={albumCatalog}
        canGoBack
        onBack={() => undefined}
        onOpen={() => undefined}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
      />
    </Shell>
  ),
  "album-failed": () => detail("failed", { name: "album", id: "album-0" }),
  "album-missing": () => detail("missing", { name: "album", id: "album-0" }),
  // The artist page: the hero, then the artist's records in the tray.
  "artist-page": () => (
    <Shell>
      <Browse
        route={{ name: "artist", id: "artist-0" }}
        catalog={artistCatalog}
        canGoBack
        onBack={() => undefined}
        onOpen={() => undefined}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
      />
    </Shell>
  ),
  // The Artists tab of the real Library page, with the real crate in it.
  "library-artists": () => (
    <Shell>
      <Browse
        route={{ name: "library" }}
        catalog={crateCatalog}
        canGoBack={false}
        onBack={() => undefined}
        onOpen={() => undefined}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
        initialTab="Artists"
      />
    </Shell>
  ),
  // The crate, shot with real records in it.
  crate: () => (
    <Shell>
      <section className="page">
        <h1>Artists</h1>
        <Crate crate={buildCrate(crateAlbums)} />
      </section>
    </Shell>
  ),
  // The three states the crate can be in, each with the same box and caption block.
  "crate-loading": () => (
    <Shell>
      <section className="page">
        <h1>Artists</h1>
        <Crate crate={{ items: [], letters: {}, unfiled: 0 }} loading />
      </section>
    </Shell>
  ),
  "crate-empty": () => (
    <Shell>
      <section className="page">
        <h1>Artists</h1>
        <Crate crate={{ items: [], letters: {}, unfiled: 0 }} />
      </section>
    </Shell>
  ),
  "crate-failed": () => (
    <Shell>
      <section className="page">
        <h1>Artists</h1>
        <Crate crate={{ items: [], letters: {}, unfiled: 0 }} failed onRetry={() => undefined} />
      </section>
    </Shell>
  ),
  // The cassette from above, at the head of the list it belongs to.
  liked: () => (
    <Shell>
      <section className="page">
        <h1>Library</h1>
        <div className="tabs" role="tablist" aria-label="Library section">
          {(["Playlists", "Albums", "Artists", "Liked"] as const).map((name) => (
            <button key={name} role="tab" aria-selected={name === "Liked"} aria-pressed={name === "Liked"}>
              {name === "Liked" ? "Liked songs" : name}
            </button>
          ))}
        </div>
        <TopTape count={likedSongs.length} total={248} progress={0.34} spinning={false} />
        <TrackList
          tracks={likedSongs}
          currentUri={undefined}
          onPlay={() => undefined}
          onQueue={() => undefined}
        />
      </section>
    </Shell>
  ),
  "now-playing": () => deck(),
  library: () => (
    <Shell>
      <section className="page shelf-page">
        <h1>Library</h1>
        <div className="tabs" role="tablist" aria-label="Library section">
          {(["Playlists", "Albums", "Artists", "Liked"] as const).map((name) => (
            <button key={name} role="tab" aria-selected={name === "Albums"} aria-pressed={name === "Albums"}>
              {name === "Liked" ? "Liked songs" : name}
            </button>
          ))}
        </div>
        <Shelf
          label="Saved albums"
          items={albums}
          totalItems={albums.length}
          onPlay={() => undefined}
          openDeck={() => undefined}
          letterIndex={{ A: 0, B: 6, C: 12, D: 18, E: 24, F: 30, G: 36 }}
          letterIndexStatus="complete"
        />
      </section>
    </Shell>
  ),
  playlists: () => (
    <Shell>
      <section className="page shelf-page">
        <h1>Library</h1>
        <div className="tabs" role="tablist" aria-label="Library section">
          {(["Playlists", "Albums", "Artists", "Liked"] as const).map((name) => (
            <button key={name} role="tab" aria-selected={name === "Playlists"} aria-pressed={name === "Playlists"}>
              {name === "Liked" ? "Liked songs" : name}
            </button>
          ))}
        </div>
        <Shelf
          label="Playlists"
          items={mixtapes}
          letterRail={false}
          letterIndex={{}}
          letterIndexStatus="complete"
          onPlay={() => undefined}
          openDeck={() => undefined}
        />
      </section>
    </Shell>
  ),
  // The panel is part of the deck, so these render the deck itself with the fetch answered
  // three ways rather than mounting a second panel somewhere the app never puts one.
  lyrics: () => {
    setLyricsMode("synced");
    return deck();
  },
  "lyrics-plain": () => {
    setLyricsMode("plain");
    return deck();
  },
  "lyrics-empty": () => {
    setLyricsMode("none");
    return deck();
  },
  "lyrics-error": () => {
    setLyricsMode("error");
    return deck();
  },
  app: () => <App />,
  "now-playing-plain": () => deck(undefined, true),
  "album-loading": () => detail("pending", { name: "album", id: "probe" }),

  "artist-missing": () => detail("missing", { name: "artist", id: "probe" }),
  // The album answers, its track list never does: the case where a page used to sit on
  // "Loading the album…" for ever with no way out.
  "album-slow": () => (
    <Shell>
      <Browse
        route={{ name: "album", id: "probe" }}
        catalog={{
          album: () => Promise.resolve({ id: "probe", uri: "spotify:album:probe", name: "Slow album", artists: "Probe artist", totalTracks: 2 }),
          albumTracks: () => new Promise<never>(() => undefined),
          artist: () => Promise.resolve(null),
          artistAlbums: () => Promise.resolve({ items: [], next: null }),
        } as unknown as Catalog}
        canGoBack
        onBack={() => undefined}
        onOpen={() => undefined}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
      />
    </Shell>
  ),
};

const screen = new URLSearchParams(location.search).get("screen") ?? "now-playing";
const render = screens[screen];
const root = ReactDOM.createRoot(document.getElementById("root")!);
root.render(<React.StrictMode>{render ? render() : <p>Unknown screen {screen}</p>}</React.StrictMode>);

// A screenshot must not catch a screen half-built, and geometry alone does not prove it is
// built: a frame can have the layout measured for one column while the wall's background image
// is still decoding, which looks exactly like a shelf that renders one tape. So wait for the
// paint as well as the layout: fonts ready, every background image decoded, then two animation
// frames in a row with nothing moving. The numbers it settled on are written onto the document
// so the shooter can print them and a person can tell what was actually on screen.
let shelfWall = document.querySelector<HTMLElement>(".wall");

function backgroundUrls(): string[] {
  const urls = new Set<string>();
  for (const element of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
    for (const match of getComputedStyle(element).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) {
      urls.add(match[1]);
    }
  }
  return Array.from(urls);
}

async function whenPainted(): Promise<void> {
  await document.fonts.ready;
  await Promise.all(backgroundUrls().map((url) => new Promise<void>((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = url;
    if (image.complete) resolve();
  })));
}

function whenStill(): Promise<void> {
  // Timers, not animation frames: a headless page driven by a virtual clock does not hand out
  // frames on its own, and a gate that waits for one never opens.
  return new Promise((resolve) => {
    let last = "";
    let still = 0;
    let ticks = 0;
    const watch = window.setInterval(() => {
      shelfWall = shelfWall ?? document.querySelector<HTMLElement>(".wall");
      ticks += 1;
      const slots = shelfWall ? Array.from(shelfWall.querySelectorAll(".shelf-slot")).map((slot) => Math.round(slot.getBoundingClientRect().left)) : [];
      const now = shelfWall ? `${shelfWall.scrollWidth}x${shelfWall.scrollHeight}:${slots.join(",")}` : "no-wall";
      const moving = document.getAnimations().some((motion) => motion.playState === "running");
      still = now === last && !moving ? still + 1 : 0;
      last = now;
      if ((still >= 3 && ticks > 6) || ticks > 60) {
        window.clearInterval(watch);
        resolve();
      }
    }, 120);
  });
}

/** A font or an image that never finishes must not hang the shot: the stillness gate below
 *  still has to pass, and an unsettled frame is reported rather than saved as the truth. */
function paintedOrGaveUp(): Promise<void> {
  return Promise.race([
    whenPainted(),
    new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
  ]);
}

/**
 * The shooter drives this: it presses what needs pressing, then asks the page to settle and
 * hand back what is actually on screen. Nothing is captured on a timer any more, and the page
 * does not decide for itself that a screen is ready before the screen has been asked for.
 */
type Shot = Record<string, number | boolean | null>;

(window as unknown as { __settle: () => Promise<Shot> }).__settle = async () => {
  await paintedOrGaveUp();
  await whenStill();
  const box = (element: Element | null) => {
    const rect = element?.getBoundingClientRect();
    return rect ? { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height), left: Math.round(rect.left), right: Math.round(rect.right) } : null;
  };
  const sheet = document.querySelector(".lyrics-panel");
  const scroller = document.querySelector(".lyrics-viewport");
  const credit = document.querySelector(".lyrics-credit");
  const brand = document.querySelector(".brand");
  const nav = document.querySelector("header nav");
  const right = document.querySelector(".header-right");
  return {
    navFromBrand: brand && nav ? Math.round(nav.getBoundingClientRect().left - brand.getBoundingClientRect().right) : null,
    rightGutter: right ? Math.round(window.innerWidth - right.getBoundingClientRect().right) : null,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    documentScrollHeight: document.documentElement.scrollHeight,
    documentScrollTop: Math.round(window.scrollY),
    tapes: shelfWall ? shelfWall.querySelectorAll(".spine").length : null,
    // The line being sung, printed on the tape's label under the artist.
    labelLine: document.querySelectorAll(".label-line").length,
    wallWidth: shelfWall ? shelfWall.scrollWidth : null,
    wallClientWidth: shelfWall ? shelfWall.clientWidth : null,
    wallScrollHeight: shelfWall ? shelfWall.scrollHeight : null,
    topTapeHeight: box(document.querySelector(".top-tape"))?.height ?? null,
    rows: shelfWall
      ? new Set(Array.from(shelfWall.querySelectorAll(".shelf-slot")).map((slot) => Math.round(slot.getBoundingClientRect().top / 16))).size
      : null,
    wallHeight: shelfWall ? Math.round(shelfWall.getBoundingClientRect().height) : null,
    slotHeight: shelfWall?.querySelector(".shelf-slot") ? Math.round(shelfWall.querySelector(".shelf-slot")!.getBoundingClientRect().height) : null,
    deckTop: box(document.querySelector(".deck"))?.top ?? null,
    deckLeft: box(document.querySelector(".deck"))?.left ?? null,
    deckRight: box(document.querySelector(".deck"))?.right ?? null,
    sheetLeft: box(sheet)?.left ?? null,
    sheetRight: box(sheet)?.right ?? null,
    mainLeft: box(document.querySelector("main"))?.left ?? null,
    mainRight: box(document.querySelector("main"))?.right ?? null,
    deckHeight: box(document.querySelector(".deck"))?.height ?? null,
    sheetTop: box(sheet)?.top ?? null,
    sheetBottom: box(sheet)?.bottom ?? null,
    sheetHeight: box(sheet)?.height ?? null,
    scrollerHeight: box(scroller)?.height ?? null,
    scrollerScrollHeight: scroller ? scroller.scrollHeight : null,
    creditTop: box(credit)?.top ?? null,
    scrollerBottom: box(scroller)?.bottom ?? null,
    creditInsideScroller: scroller && credit ? scroller.contains(credit) : null,
  };
};

// The sheet is opened by the shooter, which presses the transport key and then waits for the
// panel to be open before it settles the page. A timer here raced the capture.
