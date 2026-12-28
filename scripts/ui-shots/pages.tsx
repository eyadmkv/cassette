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

/** The screens worth looking at, rendered from the real components and the real stylesheets. */

const track: Track = {
  id: "spotify:track:probe",
  title: "Probe track",
  artist: "Probe artist",
  album: "Probe album",
  albumId: "spotify:album:probe",
  durationMs: 240_000,
};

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

const albums: ShelfItem[] = Array.from({ length: 40 }, (_, index) => ({
  id: `album-${index}`,
  name: `Album ${String(index).padStart(2, "0")}`,
  by: "Artist",
  trackCount: 1 + ((index * 7) % 25),
}));

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header>
        <span className="brand">cassette</span>
        <nav aria-label="Main">
          <button>Library</button>
          <button aria-current="page">Home</button>
        </nav>
        <p role="status">Connected to Spotify</p>
      </header>
      <main>
        <div className="view">{children}</div>
      </main>
    </div>
  );
}

function deck(extra?: React.ReactNode) {
  return (
    <Shell>
      <NowPlaying
        pulled={false}
        track={track}
        playing
        pausable
        position={42_000}
        duration={240_000}
        snapshot={snapshot}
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
  face: "paper" as const,
  subtitle: `${count} tracks`,
}));

const screens: Record<string, () => React.ReactNode> = {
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
          letterIndex={{}}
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
  "lyrics-empty": () => {
    setLyricsMode("none");
    return deck();
  },
  "lyrics-error": () => {
    setLyricsMode("error");
    return deck();
  },
  app: () => <App />,
};

const screen = new URLSearchParams(location.search).get("screen") ?? "now-playing";
const render = screens[screen];
const root = ReactDOM.createRoot(document.getElementById("root")!);
root.render(<React.StrictMode>{render ? render() : <p>Unknown screen {screen}</p>}</React.StrictMode>);

// The sheet is opened from the transport, so the lyrics screens press that key the way a
// person would rather than rendering a state the app cannot reach.
if (screen.startsWith("lyrics")) {
  window.setTimeout(() => document.querySelector<HTMLElement>(".key-lyrics")?.click(), 1200);
}
