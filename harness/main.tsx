import React from "react";
import ReactDOM from "react-dom/client";
import "../src/styles.css";
import "../src/shelf.css";
import "../src/deck.css";
import { Shelf, type ShelfItem } from "../src/Shelf";
import { NowPlaying } from "../src/NowPlaying";
import { emptySnapshot, type Track } from "../src/lib/playback";

/**
 * Measures the layout invariants the shelf and deck have to keep at the minimum window
 * (900 x 640): the A to Z rail stays out of flow, the shelf scroller keeps the same height
 * whether the rail is open or shut, and the shell itself never scrolls. Renders the real
 * components inside the real shell markup; only the data is fake.
 */

const items: ShelfItem[] = Array.from({ length: 60 }, (_, index) => ({
  id: `album-${index}`,
  name: `Album ${String(index).padStart(2, "0")}`,
  by: "Artist",
  // Spread across the track counts a library really holds, so the row shows real variation.
  trackCount: 1 + ((index * 7) % 25),
}));

const track: Track = {
  id: "spotify:track:1",
  title: "A track",
  artist: "An artist",
  album: "An album",
  durationMs: 180_000,
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header>
        <span className="brand">cassette</span>
        <nav aria-label="Main">
          <button aria-current="page">Library</button>
          <button>Home</button>
        </nav>
        <p role="status">Connected</p>
      </header>
      <main>
        <div className="view">{children}</div>
      </main>
    </div>
  );
}

function shelfPage() {
  return (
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
        label="Library"
        items={items}
        totalItems={items.length}
        onPlay={() => undefined}
        openDeck={() => undefined}
        letterIndex={{}}
        letterIndexStatus="complete"
      />
    </section>
  );
}

function deckPage() {
  return (
    <>
      <NowPlaying
        pulled={false}
        track={track}
        playing={false}
        pausable={false}
        position={0}
        duration={0}
        snapshot={{ ...emptySnapshot, connection: "ready", track }}
        engine={null}
        draft={null}
        setDraft={() => undefined}
        run={() => Promise.resolve()}
        toggle={() => undefined}
      />
    </>
  );
}

type Reading = Record<string, unknown>;

function read(tag: string): Reading {
  const shell = document.querySelector<HTMLElement>(".shell");
  const wall = document.querySelector<HTMLElement>(".wall");
  const dock = document.querySelector<HTMLElement>(".alphabet-dock");
  const ledge = document.querySelector<HTMLElement>(".ledge");
  const strip = document.querySelector<HTMLElement>(".alphabet-strip");
  const panel = document.querySelector<HTMLElement>(".alphabet-panel");
  const deck = document.querySelector<HTMLElement>(".deck");
  const rect = (element: HTMLElement | null) => (element ? Math.round(element.getBoundingClientRect().bottom) : null);
  return {
    tag,
    window: `${window.innerWidth}x${window.innerHeight}`,
    dockPosition: dock ? getComputedStyle(dock).position : null,
    wallClientHeight: wall?.clientHeight ?? null,
    shellScrollHeight: shell?.scrollHeight ?? null,
    shellClientHeight: shell?.clientHeight ?? null,
    documentScrollHeight: document.documentElement.scrollHeight,
    alphabetPanelBottom: rect(panel),
    alphabetStripBottom: rect(strip),
    ledgeBottom: rect(ledge),
    deckBottom: rect(deck),
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  const root = ReactDOM.createRoot(document.getElementById("root")!);
  const readings: Reading[] = [];

  const params = new URLSearchParams(location.search);
  const only = params.get("page");
  if (only === "shelf" && params.get("rail") === "open") {
    root.render(<Shell>{shelfPage()}</Shell>);
    await wait(500);
    document.querySelector<HTMLElement>(".alphabet-toggle")?.click();
    await wait(500);
    readings.push(read("shelf, rail open"));
    document.getElementById("out")!.textContent = JSON.stringify(readings, null, 1);
    return;
  }
  if (only === "shelf") {
    root.render(<Shell>{shelfPage()}</Shell>);
    await wait(800);
    readings.push(read("shelf"));
    document.getElementById("out")!.textContent = JSON.stringify(readings, null, 1);
    return;
  }
  if (only === "home") {
    root.render(<Shell>{deckPage()}</Shell>);
    await wait(800);
    readings.push(read("home"));
    document.getElementById("out")!.textContent = JSON.stringify(readings, null, 1);
    return;
  }

  root.render(<Shell>{shelfPage()}</Shell>);
  await wait(600);
  readings.push(read("shelf, rail shut"));
  const toggle = document.querySelector<HTMLElement>(".alphabet-toggle");
  toggle?.click();
  await wait(600);
  readings.push(read("shelf, rail open"));

  root.render(<Shell>{deckPage()}</Shell>);
  await wait(600);
  readings.push(read("home"));

  document.getElementById("out")!.textContent = JSON.stringify(readings, null, 1);
}

void run();
