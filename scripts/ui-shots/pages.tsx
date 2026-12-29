import React from "react";
import ReactDOM from "react-dom/client";
import "../../src/styles.css";
import "../../src/shelf.css";
import "../../src/deck.css";
import "../../src/lyrics.css";
import App, { NAV, type Route } from "../../src/App";
import { NowPlaying } from "../../src/NowPlaying";
import { MiniPlayer } from "../../src/MiniPlayer";
import { LyricsVerdict } from "../../src/LyricsVerdict";
import { recommendSource, type LyricsCandidate } from "../../src/lib/lyrics/sources";
import { LyricsSourcePicker } from "../../src/LyricsSourcePicker";
import { Shelf, type ShelfItem } from "../../src/Shelf";
import { emptySnapshot, type Track } from "../../src/lib/playback";
import { setLyricsMode } from "./stub-native";
import { writeTheme } from "../../src/lib/theme";
import { Browse } from "../../src/Browse";
import { Search } from "../../src/Search";
import { Crate } from "../../src/Crate";
import { Settings } from "../../src/Settings";
import { DEFAULT_DISCORD_SETTINGS } from "../../src/lib/discord-presence";
import { buildCrate } from "../../src/lib/crate";
import type { Album } from "../../src/lib/spotify/types";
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

/**
 * The library these screens are shot with. The names are invented, and they are invented to read
 * like a real library rather than like a test: a stress-test string in a screenshot looks like a
 * bug to anyone who does not know it is deliberate. One record is Arabic, because his own library
 * is full of them and the shelf and the tray have to place an RTL title by its own edge.
 */
const LIBRARY: ReadonlyArray<{ artist: string; albums: readonly string[] }> = [
  { artist: "Marina Fell", albums: ["Low Tide", "Harbour Lights", "مواسم"] },
  { artist: "The Quiet Hours", albums: ["Nightbus"] },
  { artist: "Cedar & Ash", albums: ["Long Way", "Ledger"] },
  { artist: "نور الشام", albums: ["ضوء خفيف"] },
  { artist: "Ivo Petrov", albums: ["Winter Palace", "Glass Ferry"] },
  { artist: "Sable Court", albums: ["Small Hours", "Paper Rooms"] },
  { artist: "Hana Sato", albums: ["Blue Hour", "Low Ceiling"] },
  { artist: "The Lantern Club", albums: ["After the Fair", "Slow Parade"] },
  { artist: "Elias Rook", albums: ["Fieldwork", "The Orchard"] },
  { artist: "Mira Vance", albums: ["Glasshouse", "Northlight"] },
  { artist: "Rua Sound", albums: ["Terrace", "Nightshift"] },
  { artist: "Cormac Doyle", albums: ["Long Room"] },
  { artist: "Ada Winters", albums: ["Kite", "Rooftops"] },
  { artist: "Little Fires", albums: ["Harvest"] },
  { artist: "Sons of the Vale", albums: ["Nightjar"] },
  { artist: "Ola Brandt", albums: ["Lamplight"] },
  { artist: "Kestrel", albums: ["Hollow Pines", "Paper Sky"] },
  { artist: "Tomas Reiner", albums: ["Field Notes"] },
  { artist: "June Alvar", albums: ["Daylight"] },
  { artist: "The Ferrymen", albums: ["Saltmarsh"] },
  { artist: "Pale Harbour", albums: ["Salt"] },
  { artist: "Neve Okafor", albums: ["Half Light"] },
];

/** Every record in the library, in the order a shelf files them. */
const libraryRecords = LIBRARY.flatMap(({ artist, albums: records }) => records.map((name) => ({ artist, name })));

const albums: ShelfItem[] = libraryRecords.map((record, index) => ({
  id: `album-${index}`,
  name: record.name,
  by: record.artist,
  trackCount: 8 + ((index * 5) % 6),
  image: coverFor(index, index % 9 === 7),
}));

/** The app's header, drawn here rather than mounted: the same NAV list the app renders, with
    the lit tab taken from the screen being drawn. Reading NAV instead of repeating the five is
    what keeps a still from inventing a tab the app does not have. */
function Shell({ children, tab = "library" }: { children: React.ReactNode; tab?: Route["name"] }) {
  return (
    <div className="shell">
      <header>
        <div className="header-left">
          <span className="brand">cassette</span>
          <nav aria-label="Main">
            {NAV.map((item) => (
              <button
                key={item.label}
                aria-current={item.route.name === tab ? "page" : undefined}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        {/* The readout plate the app draws on the right: status, seam, version. */}
        <div className="header-right readout">
          <p role="status">Connected to Spotify</p>
          <span className="readout-seam" aria-hidden="true" />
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
    <Shell tab="now">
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
        like={{ saved: true, canModify: true, onToggle: () => undefined }}
      />
      {extra}
    </Shell>
  );
}

/** The deck holding a file from this computer, with the words that sit beside it. */
const localDeckTrack: Track = {
  id: "local:D:\\Music\\Kitchen 2019\\01 - first take.flac",
  title: "First take",
  artist: "Eyad",
  album: "Kitchen 2019",
  albumId: "recorded at home\u001fkitchen 2019",
  durationMs: 214_000,
  lyricsPath: "D:\\Music\\Kitchen 2019\\01 - first take.lrc",
};

function localDeck() {
  return (
    <Shell tab="now">
      <NowPlaying
        pulled={false}
        track={localDeckTrack}
        playing
        pausable
        position={42_000}
        duration={214_000}
        snapshot={{ ...snapshot, track: localDeckTrack, durationMs: 214_000 }}
        engine={null}
        draft={null}
        setDraft={() => undefined}
        run={() => Promise.resolve()}
        toggle={() => undefined}
      />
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

function detail(
  answer: "pending" | "failed" | "missing",
  route: { name: "album" | "artist"; id: string },
  canGoBack = true,
) {
  return (
    <Shell>
    <Browse
      route={route}
      catalog={strandedCatalog(answer)}
      canGoBack={canGoBack}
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
const likedSongs: Track[] = libraryRecords.slice(0, 12).map((record, index) => ({
  ...track,
  id: `spotify:track:liked-${index}`,
  title: `${record.name} (single)`,
  artist: record.artist,
  album: record.name,
  albumId: `spotify:album:liked-${index}`,
  artworkUrl: coverFor(index + 3, index % 5 === 3),
}));

/** A catalog that answers the Liked tab: one page of saved songs, and nothing else asked. */
const likedCatalog = {
  // A library bigger than one page, which is the case the count is for: the tape and the panel
  // both print what is loaded and what the collection holds, and they have to agree on both.
  likedTracks: async () => ({ items: likedSongs, total: 248, next: likedSongs.length }),
  saveTrack: async () => undefined,
  unsaveTrack: async () => undefined,
} as unknown as Catalog;

/** The Liked tab, rendered by the real Browse, on either kind of grant. */
const likedTab = ({ canSave }: { canSave: boolean }) => (
  <Shell>
    <Browse
      route={{ name: "library" } as Route}
      initialTab="Liked"
      catalog={likedCatalog}
      canGoBack={false}
      onBack={() => undefined}
      onOpen={() => undefined}
      onPlayTracks={() => undefined}
      onPlayContext={() => undefined}
      onQueue={() => undefined}
      shelfSettings={DEFAULT_SHELF_SETTINGS}
      canModifyLibrary={canSave}
    />
  </Shell>
);

/** The same library as records, for the crate and the artist page: real photographs, several
 *  records each, filed by artist. */
const crateAlbums: Album[] = LIBRARY.flatMap(({ artist, albums: records }, artistIndex) =>
  records.map((name, record) => ({
    id: `crate-${artistIndex}-${record}`,
    uri: `spotify:album:crate-${artistIndex}-${record}`,
    name,
    artists: artist,
    totalTracks: 8 + record,
    image: coverFor(artistIndex * 2 + record),
    // The crate's spines sample the small variant of the cover, and the front record the one its
    // sleeve is drawn from. The fixtures hold one file per cover, so the field carries the same
    // picture with a marker on the URL: the bytes are the same, and the audit can still tell which
    // of the two the code asked for instead of seeing one name for both.
    spineImage: `${coverFor(artistIndex * 2 + record)}?spine`,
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
    name: "Marina Fell",
    image: coverFor(0),
    genres: ["ambient"],
    popularity: 52,
  }),
  // Her three records include the Arabic one, because the tray must place an RTL title by its
  // own edge rather than by the shelf's.
  artistAlbums: () => Promise.resolve({
    items: crateAlbums.filter((album) => album.artists === "Marina Fell"),
    next: null,
  }),
} as unknown as Catalog;

// The crate's catalog answers the artist page too, so a record pulled out of the crate can be
// opened and come back from: a crate whose catalog cannot answer the page it opens proves
// nothing about coming back.
Object.assign(crateCatalog as object, {
  artist: () => Promise.resolve({
    id: "artist-0",
    uri: "spotify:artist:artist-0",
    name: "Marina Fell",
    image: coverFor(0),
    genres: ["ambient"],
    popularity: 52,
  }),
  artistAlbums: () => Promise.resolve({
    items: crateAlbums.filter((album) => album.artists === "Marina Fell"),
    next: null,
  }),
  album: () => Promise.resolve(crateAlbums[0]),
});

/** A catalog that answers one album page: the record and its tracks, nothing else. */
const albumFixture: Album = {
  id: "album-0",
  uri: "spotify:album:album-0",
  name: "Low Tide",
  artists: "Marina Fell",
  albumType: "album",
  releaseDate: "2021-03-12",
  releasePrecision: "day",
  totalTracks: 12,
  image: coverFor(1),
  artistIds: ["artist-0"],
};

/** Two discs, six tracks each, so the album page prints both sides and numbers the tracks A1, B1. */
const LOW_TIDE = [
  "Tidewater", "Salt Air", "The Long Pier", "Nobody on the Beach", "Grey Water", "Kettle",
  "Sand in the Car", "Winter Rates", "The Arcade Closed", "Home Before Dark", "Last Ferry", "Low Tide",
];

const albumFixtureTracks: Track[] = LOW_TIDE.map((title, index) => ({
  ...track,
  id: `spotify:track:album-0-${index}`,
  title,
  artist: albumFixture.artists,
  album: albumFixture.name,
  albumId: albumFixture.id,
  artworkUrl: albumFixture.image,
  durationMs: 214_000 + index * 9_000,
  discNumber: index < 6 ? 1 : 2,
  trackNumber: (index % 6) + 1,
}));

const albumCatalog = {
  album: () => Promise.resolve(albumFixture),
  albumTracks: () => Promise.resolve({ items: albumFixtureTracks, next: null }),
} as unknown as Catalog;

/**
 * A catalog that answers one search. The query is typed into the real search box by the shooter,
 * so the still shows the page a person gets, not a page handed its results as a prop.
 */
// The lead sleeve is the whole frame of the photograph the deck's J-card shows, so one record
// wears the same cover in both stills. On the tight crop it used to use, the search still showed
// a different-looking sleeve for the same album, next to a page that promises whole covers.
const searchAlbum = { ...albumFixture, id: "search-album-0", image: "./fixtures/cover-1.jpg" };
const searchCatalog = {
  searchTracks: () => Promise.resolve({
    items: [
      { ...track, id: "spotify:track:s1", title: "Low Tide", artist: "Marina Fell", album: "Low Tide", albumId: searchAlbum.id, artworkUrl: searchAlbum.image, durationMs: 214_000 },
      { ...track, id: "spotify:track:s2", title: "Tidewater", artist: "Marina Fell", album: "Low Tide", albumId: searchAlbum.id, artworkUrl: searchAlbum.image, durationMs: 216_000 },
      { ...track, id: "spotify:track:s3", title: "Salt Air", artist: "Marina Fell", album: "Low Tide", albumId: searchAlbum.id, artworkUrl: searchAlbum.image, durationMs: 223_000 },
      { ...track, id: "spotify:track:s4", title: "Low Tide (Reprise)", artist: "The Ferrymen", album: "Saltmarsh", albumId: "search-album-1", artworkUrl: coverFor(30), durationMs: 189_000 },
    ],
    next: null,
  }),
  searchAlbums: () => Promise.resolve({
    items: [searchAlbum, { ...searchAlbum, id: "search-album-1", name: "Saltmarsh", artists: "The Ferrymen", image: coverFor(30) }],
    next: null,
  }),
  searchArtists: () => Promise.resolve({
    items: [{ id: "artist-0", uri: "spotify:artist:artist-0", name: "Marina Fell", image: coverFor(0), genres: ["ambient"], popularity: 52 }],
    next: null,
  }),
  // The page asks all four kinds at once when the filter is All: a kind left unanswered is a
  // thrown promise, and a search page that failed to answer would be shot as an error.
  searchPlaylists: () => Promise.resolve({
    items: [{ id: "playlist-0", name: "Low tide, late night", trackCount: 24, image: coverFor(4) }],
    next: null,
  }),
} as unknown as Catalog;

/** Scrolls the rack to its last row once it has laid out, so a still can show the end of it. */
function ScrollToEnd() {
  React.useEffect(() => {
    // The rack lays out after it has measured the window, so a single scroll on mount is lost.
    // Keep pushing it to the end for a moment, then stop.
    let tries = 0;
    const timer = window.setInterval(() => {
      const wall = document.querySelector(".wall");
      if (wall) wall.scrollTop = wall.scrollHeight;
      tries += 1;
      if (tries > 12) window.clearInterval(timer);
    }, 60);
    return () => window.clearInterval(timer);
  }, []);
  return null;
}

/** A catalog whose only interesting answer is forty playlists, so the rack overflows the window. */
const playlistsCatalog = {
  playlists: async (offset = 0) => ({
    items: Array.from({ length: 40 }, (_, index) => ({
      id: `pl-${index}`,
      uri: `spotify:playlist:${index}`,
      name: `Playlist ${String(index + 1).padStart(2, "0")}`,
      trackCount: 8 + index,
    })).slice(offset, offset + 50),
    next: null,
  }),
} as unknown as Catalog;

/** The Library page with its own route, so a record can be opened and come back from. */
function CrateReturn() {
  const [route, setRoute] = React.useState<Route>({ name: "library" });
  return (
    <Shell>
      <Browse
        route={route}
        catalog={crateCatalog}
        canGoBack={route.name !== "library"}
        onBack={() => setRoute({ name: "library" })}
        onOpen={setRoute}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        onRememberLocalTracks={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
        initialTab="Artists"
      />
    </Shell>
  );
}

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
        onRememberLocalTracks={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
      />
    </Shell>
  ),
  // The record page for a folder on this computer: the sleeve is its cover when the files carried
  // one, the rows play from this computer, and the print line says what is in the folder.
  "local-album": () => (
    <Shell>
      <Browse
        route={{ name: "album", id: "recorded at home\u001fkitchen 2019", local: true }}
        catalog={albumCatalog}
        canGoBack
        onBack={() => undefined}
        onOpen={() => undefined}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        onRememberLocalTracks={() => undefined}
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
        onRememberLocalTracks={() => undefined}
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
        onRememberLocalTracks={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
        initialTab="Artists"
      />
    </Shell>
  ),
  // The crate, flipped, opened and come back from. The shooter drives this one: it flips a few
  // records in, opens the record at the front, presses Back, and reads which record is at the
  // front again. A crate that forgot where you were lands on the first record, which is the
  // fault this screen exists to catch.
  "crate-return": () => <CrateReturn />,
  // The same Artists tab filed by record count, reached the way a person reaches it: the shooter
  // presses the sort control and picks the second option.
  "library-artists-count": () => (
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
        onRememberLocalTracks={() => undefined}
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
  // The real Liked tab: the cassette, then the record under the hand on the left and the list on
  // the right. Only the catalog's answer is faked, so the still shows the page that ships.
  liked: () => likedTab({ canSave: true }),
  // The same page with the hand on the third row: the panel fills, and the tape and its label
  // take the hovered record's colours and name.
  "liked-hover": () => likedTab({ canSave: true }),
  // A grant made before Cassette asked to save songs: every heart is filled, because these songs
  // are saved, and none of them can be pressed.
  "liked-readonly": () => likedTab({ canSave: false }),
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
  // The shelf with local tapes on it, in the six cases the design argues about: a Spotify album
  // with a cover, a local album that has artwork, a single file whose name is all it has, a
  // mixtape, a folder of three hundred loose tracks, and a Spotify album with no cover at all.
  "local-shelf": () => {
    // A library, not a demo row: the shelf fills the window with planks, which is what the shelf
    // is for. The first row carries the two tapes the design argues about, a local album whose
    // art came out of its tags beside a Spotify album printed to the edge, and the rest is what a
    // real library looks like: mostly records, a couple of home recordings, one mixtape, one
    // folder of loose files.
    const fillers: ShelfItem[] = Array.from({ length: 24 }, (_, index) => {
      const names = [
        ["Salt Flats", "Nadia Rizk"], ["Paper Radio", "The Loom"], ["Winter Ferry", "Okra"],
        ["Blue Hour", "Samir Haddad"], ["Tin Roof", "Marguerite"], ["Slow Weather", "Nadia Rizk"],
        ["Harbour Lights", "The Loom"], ["Dust and Rain", "Okra"], ["Night Bus", "Samir Haddad"],
        ["Field Notes", "Marguerite"], ["Copper Wire", "Nadia Rizk"], ["Long Way Round", "The Loom"],
        ["Second Language", "Okra"], ["Riverbed", "Samir Haddad"], ["Honeycomb", "Marguerite"],
        ["Static Bloom", "Nadia Rizk"], ["Milk Teeth", "The Loom"], ["Held Open", "Okra"],
        ["Small Hours", "Samir Haddad"], ["Green Room", "Marguerite"], ["Tape Hiss", "Nadia Rizk"],
        ["Weather Report", "The Loom"], ["Door Left Open", "Okra"], ["First Light", "Samir Haddad"],
      ];
      const [name, by] = names[index % names.length];
      return {
        id: `sp-fill-${index}`,
        name,
        by,
        image: coverFor(index % 9),
        trackCount: 8 + (index % 7),
        uri: `spotify:album:fill-${index}`,
      };
    });
    const items: ShelfItem[] = [
      { id: "sp-1", name: "Low Tide", by: "Marina Fell", image: coverFor(1), trackCount: 12, uri: "spotify:album:1" },
      { id: "local:album:a|b", name: "Kitchen 2019", by: "Recorded at home", image: coverFor(7), trackCount: 9, source: "local", written: true, side: null },
      // A single file whose name is all it has: the transform has already taken the number off
      // and split the artist out, so this is what the spine is handed.
      { id: "local:album:c|d", name: "First take", by: "Marina Fell", trackCount: 1, face: "blank", source: "local", written: true, side: null },
      { id: "mix-1", name: "Sunday tapes", by: "18 tracks", trackCount: 18, face: "paper", uri: "spotify:playlist:1" },
      { id: "local:folder:eyad|music", name: "Eyad", by: "Music", trackCount: 300, face: "blank", source: "local", written: true, side: null },
      { id: "sp-2", name: "No cover", by: "Somebody", trackCount: 7, uri: "spotify:album:2" },
      ...fillers,
    ];
    return (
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
            items={items}
            totalItems={items.length}
            letterIndex={{ E: 4, K: 1, L: 0, N: 5, S: 3 }}
            letterIndexStatus="complete"
            onPlay={() => undefined}
            openDeck={() => undefined}
          />
        </section>
      </Shell>
    );
  },
  // The real Playlists tab, through the real Browse, with forty playlists and the wall scrolled
  // to its last row. This is the screen the bug was reported on.
  "library-playlists": () => (
    <Shell>
      <Browse
        route={{ name: "library" }}
        catalog={playlistsCatalog}
        canGoBack={false}
        onBack={() => undefined}
        onOpen={() => undefined}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onQueue={() => undefined}
        onRememberLocalTracks={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
        initialTab="Playlists"
      />
      <ScrollToEnd />
    </Shell>
  ),
  // Forty playlists, so the rack has more rows than the window and the wall has to scroll. The
  // screen scrolls itself to the bottom after mounting, because a still of the top of a list
  // proves nothing about whether the list can be read to its end.
  "playlists-many": () => {
    const many: ShelfItem[] = Array.from({ length: 40 }, (_, index) => ({
      id: `pl-${index}`,
      name: `Playlist ${String(index + 1).padStart(2, "0")}`,
      by: `${8 + index} tracks`,
      trackCount: 8 + index,
      face: "paper",
      uri: `spotify:playlist:${index}`,
    }));
    return (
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
            items={many}
            letterRail={false}
            letterIndex={{}}
            letterIndexStatus="complete"
            onPlay={() => undefined}
            openDeck={() => undefined}
          />
          <ScrollToEnd />
        </section>
      </Shell>
    );
  },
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
  // The deck on a file from this computer: the words come from the .lrc beside it, which the scan
  // found, so nothing is looked up and nothing is matched.
  "lyrics-local": () => {
    // The providers answer nothing here on purpose: every line in the still has to come from the
    // file beside the song, so a still with lines proves the sidecar reached the panel.
    setLyricsMode("none");
    return localDeck();
  },
  // A sheet with word timing: the line being sung has one word lit, the words already sung in it
  // behind, and the words still to come muted. That is the difference this screen exists to show.
  "lyrics-words": () => {
    setLyricsMode("words");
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
  // The search page with nothing typed yet: the shooter types the query, because the still has to
  // show what a person gets, not what a prop says.
  "launch-search": () => (
    <Shell tab="search">
      <Search
        catalog={searchCatalog}
        onPlayTracks={() => undefined}
        onPlayContext={() => undefined}
        onOpen={() => undefined}
      />
    </Shell>
  ),
  // The three ways the shelf's art window could behave, side by side at the shelf's real size.
  // Nothing here is app code: the only difference between the three is the inline style on the
  // image, which is the point of the picture.
  "crop-options": () => {
    const COVER = "./fixtures/cover-word.jpg";
    const shelf = { width: 107, height: 170 } as const;
    const frame = (label: string, note: string, style: React.CSSProperties, square = false) => (
      <figure style={{ margin: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <div className="spine" style={{ ...shelf, position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end", borderRadius: 2, overflow: "hidden", background: "#272b2f" }}>
          <span className="tape-shell" style={{ ["--shell" as string]: "#5a3b2a" }} />
          <img
            className="tape-art"
            src={COVER}
            alt=""
            style={square
              ? { left: 7, right: 7, top: 7, width: 93, height: 93, objectFit: "contain", background: "#1d1b19" }
              : style}
          />
          <span className="spine-label" style={{ ["--spine-bg" as string]: "#2a2622", color: "#efe6da" }}>
            <span className="spine-title">CASSETTE</span>
            <span className="spine-artist">Marina Fell</span>
            <span className="spine-side">SIDE A</span>
          </span>
        </div>
        <figcaption style={{ textAlign: "center", maxWidth: 200 }}>
          <strong style={{ display: "block", fontSize: 15 }}>{label}</strong>
          <span style={{ fontSize: 12, lineHeight: "16px", color: "var(--color-text-secondary)" }}>{note}</span>
        </figcaption>
      </figure>
    );
    return (
      <Shell>
        <section className="page" style={{ maxWidth: 760 }}>
          <h1 style={{ fontSize: 22 }}>The same cover, three ways the art window could behave</h1>
          <div style={{ display: "flex", gap: 36, alignItems: "flex-start" }}>
            {frame("a", "Fill the window, cover: the cover fills the tape, top and bottom cropped.", { left: 7, right: 7, top: 7, bottom: 5, width: "calc(100% - 14px)", height: "calc(100% - 12px)", objectFit: "cover" })}
            {frame("b", "Whole cover, contain: nothing lost, the shell shows as bars at the sides.", { left: 7, right: 7, top: 7, bottom: 5, width: "calc(100% - 14px)", height: "calc(100% - 12px)", objectFit: "contain" })}
            {frame("c", "Square window: the cover fits whole, no bars, the tape changes shape.", {}, true)}
            {frame("today", "What it does now: the window is the image's own size, so you see a slice.", {})}
          </div>
        </section>
      </Shell>
    );
  },
  app: () => <App />,
  "now-playing-plain": () => deck(undefined, true),
  "album-loading": () => detail("pending", { name: "album", id: "probe" }),
  // Restored from the last run: a detail page with no history behind it.
  "album-nohistory": () => detail("pending", { name: "album", id: "probe" }, false),

  "artist-missing": () => detail("missing", { name: "artist", id: "probe" }),
  // The album answers, its track list never does: the case where a page used to sit on
  // "Loading the album…" for ever with no way out.
  // A loaded album, so the artist credit can be looked at: two artists, two links.
  "album-detail": () => (
    <Shell>
      <Browse
        route={{ name: "album", id: "probe" }}
        catalog={{
          album: () => Promise.resolve({
            id: "probe",
            uri: "spotify:album:probe",
            name: "Untilted",
            artists: "Autechre, Boards of Canada",
            artistIds: ["artist-autechre", "artist-boc"],
            totalTracks: 8,
            image: coverFor(1),
          }),
          albumTracks: () => Promise.resolve({ items: [], next: null }),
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
        onRememberLocalTracks={() => undefined}
        shelfSettings={DEFAULT_SHELF_SETTINGS}
      />
    </Shell>
  ),
};

// The launch-page set: the same screens, shot for a picture rather than for a gate, and named
// apart so a crop for the page cannot change the framing of the screen that is checked. The deck
// pair differs only in the record that is playing, which is chosen by `?track=` and read by the
// session stub: same frame, same crop, only the cover and the shell it colours.
screens["launch-shelf"] = screens.library;
screens["launch-crate"] = screens["library-artists"];
screens["launch-album"] = screens["album-page"];
screens["launch-deck-a"] = screens.app;
screens["launch-deck-b"] = screens.app;

// The same surface the tray window shows, framed at the two widths it has to survive: a tray
// strip and the wider one it takes inside the window.
const miniProps = {
  track,
  playing: true,
  pausable: true,
  position: 42_000,
  duration: 240_000,
  shuffle: false,
  repeat: "off" as const,
  ready: true,
  draft: null,
  setDraft: () => undefined,
  onSeek: () => undefined,
  onToggle: () => undefined,
  onPrevious: () => undefined,
  onNext: () => undefined,
  onShuffle: () => undefined,
  onRepeat: () => undefined,
};

// Settings is a page like any other, and the theme control lives in it: shot so the panel can be
// looked at in both rooms rather than only in the one the harness happens to open in.
screens["settings"] = () => (
  <Shell tab="settings">
    <Settings
      auth={{ phase: "signed-out", clientId: "a".repeat(32) }}
      snapshot={{ ...emptySnapshot, connection: "signed-out" }}
      onSaveClientId={async () => true}
      onConnect={() => undefined}
      onCancel={() => undefined}
      onDisconnect={() => undefined}
      onReset={() => undefined}
      update={{ phase: "idle" }}
      onCheckUpdate={() => undefined}
      onInstallUpdate={() => undefined}
      onRestart={() => undefined}
      shelfSettings={DEFAULT_SHELF_SETTINGS}
      onShelfSettingsChange={() => undefined}
      theme="system"
      onThemeChange={() => undefined}
      discord={DEFAULT_DISCORD_SETTINGS}
      onDiscordChange={() => undefined}
      resume
      onResumeChange={() => undefined}
    />
  </Shell>
);

screens["mini-player"] = () => (
  <div style={{ padding: 16, width: 380, background: "var(--color-canvas)" }}>
    <MiniPlayer {...miniProps} />
  </div>
);
screens["mini-player-wide"] = () => (
  <div style={{ padding: 16, width: 720, background: "var(--color-canvas)" }}>
    <MiniPlayer {...miniProps} />
  </div>
);
screens["mini-player-paused"] = () => (
  <div style={{ padding: 16, width: 380, background: "var(--color-canvas)" }}>
    <MiniPlayer {...miniProps} playing={false} pausable={false} />
  </div>
);

// The tray popup as the window draws it: the page at 380x164 with nothing else on it, so a
// still shows what a person sees when the main window is closed.
const trayProps = {
  track,
  playing: true,
  pausable: true,
  position: 42_000,
  duration: 240_000,
  shuffle: false,
  repeat: "all" as const,
  ready: true,
  draft: null,
  setDraft: () => undefined,
  onSeek: () => undefined,
  onToggle: () => undefined,
  onPrevious: () => undefined,
  onNext: () => undefined,
  onShuffle: () => undefined,
  onRepeat: () => undefined,
};

screens["mini-tray"] = () => (
  <div className="tray-body" style={{ width: 380, height: 164 }}>
    <MiniPlayer {...trayProps} />
  </div>
);

screens["mini-tray-empty"] = () => (
  <div className="tray-body" style={{ width: 380, height: 164 }}>
    <MiniPlayer
      {...trayProps}
      track={null}
      playing={false}
      pausable={false}
      ready={false}
      position={0}
      duration={0}
      repeat="off"
    />
  </div>
);

// The verdict, in the two shapes it takes: one source winning, and two that cannot be told
// apart. The tie is the one worth looking at, because "equally good" is the answer most likely
// to read as the app shrugging.
function verdictCandidate(
  provider: LyricsCandidate["provider"],
  durationSeconds: number,
  sheetLines: number,
  timed = true,
): LyricsCandidate {
  const sheet = Array.from({ length: sheetLines }, (_, index) => ({
    text: `line ${index + 1}`,
    startMs: timed ? index * 4000 : 0,
    endMs: timed ? index * 4000 + 4000 : 0,
    words: [],
  }));
  return {
    provider,
    result: {
      source: provider,
      sourceHref: "https://example.com",
      format: timed ? "lrc" : "plain",
      lyrics: "",
      durationSeconds,
      provider,
      lines: sheet,
    },
    lines: sheet,
  };
}

const verdictTrack = { ...track, durationMs: 264_000, isrc: "USUM70912345" };

const verdictPanel = (body: React.ReactNode) => (
  <section className="lyrics-panel is-open" aria-label="Lyrics">
    <div className="lyrics-heading"><h2>Lyrics</h2></div>
    <div className="lyrics-source">
      <span className="lyrics-source-label">Source</span>
      <LyricsSourcePicker choice="auto" providers={["LRCLIB", "lrc.red", "Unison"]} onChange={() => undefined} />
      <button className="lyrics-compare">Which source is better?</button>
    </div>
    {body}
    <p className="lyrics-line is-active">Ooh, I can't go any further than this</p>
    <p className="lyrics-line">Ooh, I want you so badly, it's my biggest wish</p>
  </section>
);

// The list as it opens, which is the part a still cannot reach by clicking.
screens["source-open"] = () => (
  <div style={{ padding: 16, width: 420 }}>
    <div className="lyrics-source">
      <span className="lyrics-source-label">Source</span>
      <LyricsSourcePicker
        choice="auto"
        providers={["LRCLIB", "lrc.red", "BiniLyrics", "LyricsPlus", "Unison", "BetterLyrics", "BetterLyrics Portato"]}
        onChange={() => undefined}
        defaultOpen
      />
    </div>
  </div>
);

screens["verdict-win"] = () => (
  <div style={{ padding: 16, width: 560 }}>
    {verdictPanel(
      <LyricsVerdict
        choice="auto"
        recommendation={recommendSource(verdictTrack, [
          verdictCandidate("LRCLIB", 264, 64),
          verdictCandidate("Unison", 264, 64, false),
          verdictCandidate("lrc.red", 312, 64),
        ])}
      />,
    )}
  </div>
);

screens["verdict-tie"] = () => (
  <div style={{ padding: 16, width: 560 }}>
    {verdictPanel(
      <LyricsVerdict
        choice="lrc.red"
        recommendation={recommendSource(verdictTrack, [
          verdictCandidate("LRCLIB", 264, 64),
          verdictCandidate("lrc.red", 264, 64),
        ])}
      />,
    )}
  </div>
);

// The same three pictures in the dark theme. A token that only holds in one theme is invisible
// to every still taken in the other, and a literal that never inverts looks fine until it does.
screens["lyrics-dark"] = () => {
  document.documentElement.dataset.theme = "dark";
  setLyricsMode("synced");
  return deck();
};
screens["source-open-dark"] = () => {
  document.documentElement.dataset.theme = "dark";
  return screens["source-open"]!();
};
screens["verdict-win-dark"] = () => {
  document.documentElement.dataset.theme = "dark";
  return screens["verdict-win"]!();
};

const params = new URLSearchParams(location.search);
const screen = params.get("screen") ?? "now-playing";
// SHOT_THEME=dark shoots any screen in the dark theme, so the whole set can be taken twice rather
// than only the three screens that had a dark twin written by hand.
//
// The choice is also written to storage, because the App screen is the real component: it reads the
// stored choice and applies it on mount, and a theme set only on the root would be replaced by the
// app's own answer a moment later. That makes the deck shot a check of the switch itself.
const forcedTheme = params.get("theme");
if (forcedTheme === "dark" || forcedTheme === "light") {
  writeTheme(forcedTheme);
  document.documentElement.dataset.theme = forcedTheme;
}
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


/**
 * Ink on the face it is written on, read off the live page.
 *
 * The active tab read as dark ink on the pressed tab's dark face for a whole release, and a still
 * cannot say whether the ink is legible: it shows the pixels, and someone has to decide what they
 * mean. So every shot now carries the measurement it was taken at, printed beside the geometry.
 *
 * The maths is written here rather than imported from src/lib/palette on purpose: the stylesheet
 * test and the capture should be two measurements that can disagree, not one measurement repeated.
 */
function inkChannel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function inkLuminance(rgb: [number, number, number]): number {
  return 0.2126 * inkChannel(rgb[0]) + 0.7152 * inkChannel(rgb[1]) + 0.0722 * inkChannel(rgb[2]);
}

function inkParse(value: string): { rgb: [number, number, number]; alpha: number } | null {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return null;
  const alpha = parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1;
  return { rgb: [parts[0], parts[1], parts[2]], alpha };
}

/**
 * The lit tab, the ink it is written in, the face that ink sits on, and the ratio between them.
 *
 * A pressed key's face is a gradient, not a flat colour, so its background-color is transparent and
 * reading that alone measures the ink against whatever happens to sit behind the key - which is how
 * a first attempt reported white ink on a light header at 1.67:1 for a tab that is white on
 * near-black metal. Every stop of the gradient is a face the label can land on, so the ratio
 * reported is the worst of them: the floor, not the average.
 */
function inkStops(value: string): [number, number, number][] {
  const stops: [number, number, number][] = [];
  for (const match of value.matchAll(/rgba?\(([^)]+)\)/g)) {
    const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((part) => Number.isFinite(part))) {
      stops.push([parts[0], parts[1], parts[2]]);
    }
  }
  return stops;
}

function inkRatio(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function litTabInk(): { ink: string; face: string; ratio: number } | null {
  const element = document.querySelector<HTMLElement>('nav button[aria-current="page"], .tabs button[aria-pressed="true"]');
  if (!element) return null;
  const style = getComputedStyle(element);
  const ink = inkParse(style.color);
  if (!ink) return null;
  const inkLum = inkLuminance(ink.rgb);

  let node: HTMLElement | null = element;
  const faces: { text: string; rgb: [number, number, number] }[] = [];
  while (node) {
    const computed = getComputedStyle(node);
    const flat = inkParse(computed.backgroundColor);
    if (flat && flat.alpha > 0.5) faces.push({ text: computed.backgroundColor, rgb: flat.rgb });
    const stops = inkStops(computed.backgroundImage === "none" ? "" : computed.backgroundImage);
    for (const stop of stops) faces.push({ text: `rgb(${stop.join(", ")})`, rgb: stop });
    if (faces.length) break;
    node = node.parentElement;
  }
  if (!faces.length) return null;

  const worst = faces.reduce((lowest, face) => {
    const ratio = inkRatio(inkLum, inkLuminance(face.rgb));
    return ratio < lowest.ratio ? { face, ratio } : lowest;
  }, { face: faces[0], ratio: inkRatio(inkLum, inkLuminance(faces[0].rgb)) });

  return { ink: style.color, face: worst.face.text, ratio: Math.round(worst.ratio * 100) / 100 };
}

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
    // Which room the still is of, and the ink the lit tab is written in on the face it sits on.
    theme: document.documentElement.dataset.theme ?? "light",
    ...(() => {
      const lit = litTabInk();
      return { tabInk: lit?.ink ?? null, tabFace: lit?.face ?? null, tabContrast: lit?.ratio ?? null };
    })(),
    rightGutter: right ? Math.round(window.innerWidth - right.getBoundingClientRect().right) : null,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    documentScrollHeight: document.documentElement.scrollHeight,
    documentScrollTop: Math.round(window.scrollY),
    tapes: shelfWall ? shelfWall.querySelectorAll(".spine").length : null,
    // Two tapes drawn over each other is a shelf that looks plausible in a still and cannot be
    // used: the slot the person aims at is not the slot that is painted. Counted as a
    // relationship between boxes, so the layout can move without the gate going red.
    overlappingTapes: (() => {
      if (!shelfWall) return null;
      const boxes = Array.from(shelfWall.querySelectorAll(".shelf-slot")).map((slot) => slot.getBoundingClientRect());
      let pairs = 0;
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
            && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
          if (overlap) pairs += 1;
        }
      }
      return pairs;
    })(),
    // The transport keys, as a relationship to the hand rather than to a pixel count: the
    // smallest key's height, and whether any two of them overlap.
    keys: (() => {
      const keys = Array.from(document.querySelectorAll(".keys .key, .deck .keys .key"));
      if (!keys.length) return null;
      const rects = keys.map((key) => key.getBoundingClientRect());
      let overlaps = 0;
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i];
          const b = rects[j];
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
            && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps += 1;
        }
      }
      return { count: keys.length, minHeight: Math.round(Math.min(...rects.map((r) => r.height))), overlaps };
    })(),
    // The record page's sleeve: the rule is a square box that the art fills, so both are read as
    // relationships - the box against itself, and the image against the box.
    sleeve: (() => {
      const sleeve = document.querySelector(".record-sleeve");
      if (!sleeve) return null;
      const rect = sleeve.getBoundingClientRect();
      const art = sleeve.querySelector("img");
      return {
        square: Math.abs(rect.width - rect.height) <= 1,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        fit: art ? getComputedStyle(art).objectFit : null,
        artFills: art ? (() => { const a = art.getBoundingClientRect(); return Math.abs(a.width - rect.width) <= 2 && Math.abs(a.height - rect.height) <= 2; })() : null,
      };
    })(),
    // The local tapes on the shelf, and the ones printed on a card: a still of the local shelf
    // that has none of either is not showing the thing it exists to show.
    localTapes: shelfWall ? shelfWall.querySelectorAll(".tape-face.is-local").length : null,
    sleeveBox: box(document.querySelector(".record-sleeve"))?.height ?? null,
    // What the lyric sheet is showing: how many lines, and whether any of them carry timing.
    lyricLines: document.querySelectorAll(".lyrics-line").length,
    // What each line actually resolved to, so a line laid out the wrong way cannot pass.
    lyricDirections: Array.from(document.querySelectorAll(".lyrics-line")).map(
      (line) => getComputedStyle(line).direction,
    ),
    // The first line that has words: how many, and the empty space between each pair. A lost space
    // between two Arabic words is not a typo, it is a different word, so this is measured rather
    // than eyeballed.
    lyricWords: (() => {
      const line = Array.from(document.querySelectorAll(".lyrics-line"))
        .find((element) => element.querySelectorAll(".lyrics-word").length > 1);
      if (!line) return null;
      const boxes = Array.from(line.querySelectorAll(".lyrics-word")).map((word) => word.getBoundingClientRect());
      const gaps = boxes.slice(1).map((box, index) => {
        const before = boxes[index];
        const centres = Math.abs((box.left + box.right) / 2 - (before.left + before.right) / 2);
        return Math.round(centres - (box.width + before.width) / 2);
      });
      return { count: boxes.length, gaps };
    })(),
    lyricTimed: Array.from(document.querySelectorAll(".lyrics-line")).some((line) => {
      const label = line.getAttribute("aria-label") ?? "";
      return !/,\s*0:00$/.test(label);
    }),
    trackRows: document.querySelectorAll(".tracklist .track").length,
    paperTapes: shelfWall ? shelfWall.querySelectorAll(".tape-face.is-paper").length : null,
    // The line being sung, printed on the tape's label under the artist.
    labelLine: document.querySelectorAll(".label-line").length,
    wallWidth: shelfWall ? shelfWall.scrollWidth : null,
    wallClientWidth: shelfWall ? shelfWall.clientWidth : null,
    wallScrollHeight: shelfWall ? shelfWall.scrollHeight : null,
    topTapeHeight: box(document.querySelector(".top-tape"))?.height ?? null,
    // What the tape's label says, and the two ends of its shell. On the hovered still these have
    // to be the hovered record's: the label reading the collection while the panel shows another
    // record is the defect this measures.
    tapeTitle: document.querySelector(".top-tape-title")?.textContent ?? null,
    tapeSubtitle: document.querySelector(".top-tape-count")?.textContent ?? null,
    tapeShell: (() => {
      const tape = document.querySelector(".top-tape");
      return tape ? getComputedStyle(tape).getPropertyValue("--liked-shell").trim() || null : null;
    })(),
    tapeShellDeep: (() => {
      const tape = document.querySelector(".top-tape");
      return tape ? getComputedStyle(tape).getPropertyValue("--liked-shell-deep").trim() || null : null;
    })(),
    panelTitle: document.querySelector(".detail-panel .detail-title")?.textContent ?? null,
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
    // The sort control and the rail, so a still can be judged on the filing it claims.
    crateSortLabel: document.querySelector(".crate-sort-label")?.textContent ?? null,
    crateRailWidth: document.querySelector(".crate-rail") ? Math.round(document.querySelector(".crate-rail")!.getBoundingClientRect().width) : null,
    crateRailOff: document.querySelector(".crate-rail")?.classList.contains("is-off") ?? null,
    crateFrontName: document.querySelector(".crate-caption strong")?.textContent ?? null,
    crateFrontRecords: (() => {
      const count = document.querySelector(".crate-caption span")?.textContent ?? "";
      const read = Number.parseInt(count, 10);
      return Number.isNaN(read) ? null : read;
    })(),
    crateDividers: document.querySelectorAll(".crate-slot.is-divider").length,
    // Where the lowest shelf plank in frame ends, so a shot can be cut on the plank instead of
    // through the middle of the tapes standing on it.
    plankBottom: (() => {
      const bottoms = Array.from(document.querySelectorAll<HTMLElement>(".rack-plank"))
        .map((plank) => Math.round(plank.getBoundingClientRect().bottom))
        .filter((bottom) => bottom > 0 && bottom <= window.innerHeight);
      return bottoms.length ? Math.max(...bottoms) : null;
    })(),
    // The cassette itself, so the two shell frames are cut to the same box.
    cassetteLeft: box(document.querySelector(".cassette"))?.left ?? null,
    cassetteTop: box(document.querySelector(".cassette"))?.top ?? null,
    cassetteWidth: (() => { const rect = box(document.querySelector(".cassette")); return rect ? rect.right - rect.left : null; })(),
    cassetteHeight: box(document.querySelector(".cassette"))?.height ?? null,
    albumSides: document.querySelectorAll(".record-side").length,
    // What the art window actually does to a cover: the rendered box against the file's own size.
    spineArtBox: (() => {
      const img = document.querySelector<HTMLImageElement>(".spine .tape-art");
      if (!img) return null;
      const rect = img.getBoundingClientRect();
      const tape = img.closest(".spine")?.getBoundingClientRect();
      const css = getComputedStyle(img);
      return `img ${Math.round(rect.width)}x${Math.round(rect.height)} at x=${Math.round(rect.left)}, natural ${img.naturalWidth}x${img.naturalHeight}, tape ${Math.round(tape?.width ?? 0)}x${Math.round(tape?.height ?? 0)}, css w=${css.width} h=${css.height} left=${css.left} right=${css.right} top=${css.top} bottom=${css.bottom} fit=${css.objectFit} src=${img.currentSrc.split("/").pop()}`;
    })(),
    // A cover drawn at its own pixel size is clipped to its top-left corner instead of being
    // scaled into the tape, which on a bright cover reads as a blank white square. Both the
    // shelf's spine and the deck's ledge use the same rule, so both are checked.
    artBoxFits: [".spine .tape-art", ".ledge-spine .tape-art"].every((selector) => {
      const img = document.querySelector<HTMLImageElement>(selector);
      if (!img) return true;
      const rect = img.getBoundingClientRect();
      const tape = img.closest(".spine, .ledge-spine")?.getBoundingClientRect();
      if (!tape) return true;
      return rect.width <= tape.width - 12 && rect.height <= tape.height - 10;
    }),
    ledgeArtBox: (() => {
      const img = document.querySelector<HTMLImageElement>(".ledge-spine .tape-art");
      if (!img) return null;
      const rect = img.getBoundingClientRect();
      const tape = img.closest(".ledge-spine")?.getBoundingClientRect();
      return `img ${Math.round(rect.width)}x${Math.round(rect.height)} at x=${Math.round(rect.left)}, natural ${img.naturalWidth}x${img.naturalHeight}, tape ${Math.round(tape?.width ?? 0)}x${Math.round(tape?.height ?? 0)}`;
    })(),
    searchQuery: (document.querySelector(".s-input") as HTMLInputElement | null)?.value ?? null,
    searchResults: document.querySelectorAll(".s-row, .s-result").length,
    // The last row of the answer, so the still can end under a whole row instead of slicing the
    // next section's heading in half.
    searchSectionBottom: (() => {
      const section = document.querySelector<HTMLElement>(".s-section");
      return section ? Math.round(section.getBoundingClientRect().bottom) : null;
    })(),
  };
};

// The sheet is opened by the shooter, which presses the transport key and then waits for the
// panel to be open before it settles the page. A timer here raced the capture.
