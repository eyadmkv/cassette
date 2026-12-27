import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Browse } from "./Browse";
import { Explore } from "./Explore";
import { Search } from "./Search";
import { Settings } from "./Settings";
import { Setup } from "./Setup";
import { createSession } from "./lib/session";
import { NowPlaying } from "./NowPlaying";
import { isTauri, openExternal } from "./lib/native";
import { createUpdater, tauriBackend, type UpdateState } from "./lib/update";
import type { AuthState } from "./lib/session";
import type { PlaybackSnapshot, Track } from "./lib/playback";
import type { ShelfItem } from "./Shelf";
import { emptySnapshot } from "./lib/playback";
import { readShelfSettings, writeShelfSettings, type ShelfSettings } from "./lib/shelf-settings";
import { syncMediaSession } from "./lib/media-session";
import {
  readCloseToBackgroundSettings,
  writeCloseToBackgroundSettings,
  syncCloseToBackgroundSetting,
  type CloseToBackgroundSettings,
} from "./lib/close-to-background";
import {
  createDiscordPresence,
  readDiscordSettings,
  writeDiscordSettings,
  type DiscordSettings,
} from "./lib/discord-presence";

export type Route =
  | { name: "now" }
  | { name: "explore" }

  | { name: "search" }
  | { name: "library" }
  | { name: "settings" }
  | { name: "album"; id: string }
  | { name: "artist"; id: string }
  | { name: "playlist"; id: string };

const NAV: { label: string; route: Route }[] = [
  { label: "Now playing", route: { name: "now" } },
  { label: "Explore", route: { name: "explore" } },
  { label: "Search", route: { name: "search" } },
  { label: "Library", route: { name: "library" } },
  { label: "Settings", route: { name: "settings" } },
];

const routeKey = (route: Route): string =>

  "id" in route ? `${route.name}:${route.id}` : route.name;

export default function App() {
  const session = useMemo(() => createSession(), []);
  const [auth, setAuth] = useState<AuthState>({ phase: "unconfigured", clientId: "" });
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(emptySnapshot);
  const [shelfPreview, setShelfPreview] = useState<{ track: Track; previousId: string | null } | null>(null);
  const [route, setRoute] = useState<Route>({ name: "now" });
  const [history, setHistory] = useState<Route[]>([]);
  const [notice, setNotice] = useState<string>("");
  const [shelfSettings, setShelfSettings] = useState<ShelfSettings>(() => readShelfSettings());
  const [discord, setDiscord] = useState<DiscordSettings>(() => readDiscordSettings());
  const [closeToBackground, setCloseToBackground] = useState<CloseToBackgroundSettings>(
    () => readCloseToBackgroundSettings(),
  );
  const presence = useMemo(() => createDiscordPresence(), []);
  const [draft, setDraft] = useState<number | null>(null);
  const startupStarted = useRef(false);
  const [update, setUpdate] = useState<UpdateState>({ phase: "idle" });
  const trackAnnouncement = useRef("");

  const updater = useMemo(
    () => createUpdater(tauriBackend, { onState: setUpdate }),

    [],
  );

  useEffect(() => session.subscribe(setAuth), [session]);

  // The system's own media controls read the session, not the window, so they
  // are driven from the snapshot every engine publishes.
  useEffect(() => {
    syncMediaSession(snapshot);
  }, [snapshot]);

  // Off until someone turns it on, and out of the playback path entirely: the
  // engine never waits on Discord, and a failure there changes nothing audible.
  useEffect(() => {
    presence.setEnabled(discord.enabled);
  }, [presence, discord.enabled]);

  useEffect(() => {
    presence.sync(snapshot);
  }, [presence, snapshot]);

  // The native close handler starts in the fail-safe state and only accepts
  // the persisted preference after this explicit frontend report.
  useEffect(() => {
    void syncCloseToBackgroundSetting(closeToBackground.enabled).catch(() => undefined);
  }, [closeToBackground.enabled]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    const attach = () => {
      const engine = session.getPlaybackEngine();
      if (!engine) return false;
      stop = engine.subscribe(setSnapshot);
      return true;
    };
    if (!attach()) {
      const timer = window.setInterval(() => {
        if (attach()) window.clearInterval(timer);

      }, 250);
      return () => {
        window.clearInterval(timer);
        stop?.();
      };
    }
    return () => stop?.();
  }, [session, auth.phase]);

  useEffect(() => {
    if (startupStarted.current) return;
    startupStarted.current = true;
    void session.start();
  }, [session]);

  // Look for an update on launch and every few hours after that. The check never

  // installs anything, and nothing restarts the app without being asked.
  useEffect(() => {
    if (!isTauri()) return;
    updater.start();
    return () => updater.stop();
  }, [updater]);

  const engine = session.getPlaybackEngine();
  const catalog = session.getCatalog();

  const updateShelfSettings = useCallback((next: ShelfSettings) => {
    setShelfSettings(next);
    writeShelfSettings(next);
  }, []);

  const updateDiscord = (next: DiscordSettings) => {
    setDiscord(next);
    writeDiscordSettings(next);
  };

  const updateCloseToBackground = (next: CloseToBackgroundSettings) => {
    setCloseToBackground(next);
    writeCloseToBackgroundSettings(next);
  };

  const run = useCallback(async (action: Promise<unknown> | undefined) => {
    if (!action) return;
    try {
      await action;
      setNotice("");
    } catch (error) {

      setNotice(error instanceof Error ? error.message : "That did not work. Try again.");
      setShelfPreview(null);
    }
  }, []);

  const openSpotify = useCallback(async (url: string) => {
    if (isTauri()) {
      await run(openExternal(url));
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }, [run]);

  const go = useCallback((next: Route) => {
    setRoute((current) => {
      setHistory((stack) => [...stack, current]);
      return next;
    });
  }, []);

  const back = useCallback(() => {
    setHistory((stack) => {
      const previous = stack[stack.length - 1];
      if (previous) setRoute(previous);
      return stack.slice(0, -1);

    });
  }, []);

  const playing = snapshot.playing;
  const track = snapshot.track;
  useEffect(() => {
    if (!shelfPreview) return;
    if (track && track.id !== shelfPreview.previousId) {
      setShelfPreview(null);
      return;
    }
    const timer = window.setTimeout(() => setShelfPreview(null), 12000);
    return () => window.clearTimeout(timer);
  }, [shelfPreview, track]);
  const duration = snapshot.durationMs || track?.durationMs || 0;
  const position = draft ?? snapshot.positionMs;

  const toggle = useCallback(() => {
    if (!engine) return;
    void run(playing ? engine.pause() : engine.play());
  }, [engine, playing, run]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;

      const busy =
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, button, [contenteditable='true'], [role='slider']");
      if (busy) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) toggle();
      } else if (event.ctrlKey && event.key === "ArrowLeft") {
        event.preventDefault();
        void run(engine?.previous());
      } else if (event.ctrlKey && event.key === "ArrowRight") {
        event.preventDefault();
        void run(engine?.next());
      }
    };
    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, run, engine]);

  useEffect(() => {
    if (!track) return;
    if (trackAnnouncement.current === track.id) return;
    trackAnnouncement.current = track.id;
  }, [track]);

  const needsSetup = auth.phase === "unconfigured";

  let screen: React.ReactNode;
  if (needsSetup) {
    screen = (
      <Setup
        clientId={auth.clientId}

        message={auth.message}
        onSave={async (value) => {
          const saved = await session.saveClientId(value);
          if (saved) setRoute({ name: "now" });
          return saved;
        }}
      />
    );
  } else if (route.name === "settings") {
    screen = (
      <Settings
        auth={auth}
        snapshot={snapshot}
        update={update}
        onSaveClientId={(value) => session.saveClientId(value)}
        onConnect={() => void run(session.connect())}

        onCancel={() => void session.cancel()}
        onDisconnect={() => void run(session.disconnect())}
        onReset={() => void run(session.reset())}
        onCheckUpdate={() => void updater.check()}
        onInstallUpdate={() => void updater.install()}
        onRestart={() => void updater.restart()}
        shelfSettings={shelfSettings}
        onShelfSettingsChange={updateShelfSettings}
        discord={discord}
        onDiscordChange={updateDiscord}
        closeToBackground={closeToBackground}
        onCloseToBackgroundChange={updateCloseToBackground}
      />
    );
  } else if (route.name === "search") {
    screen = catalog ? (
      <Search
        catalog={catalog}
        currentUri={track?.id}
        onPlayTracks={(uris, startUri) => void run(engine?.playTracks(uris, startUri))}
        onPlayContext={(uri) => void run(engine?.playContext(uri))}
        onOpen={(next) => go(next)}

      />
    ) : (
      <section className="page">
        <h1>Search</h1>
        <p>Connect Spotify to search the catalogue.</p>
      </section>
    );
  } else if (route.name === "explore" && catalog) {
    screen = (
      <Explore
        catalog={catalog}
        currentUri={track?.id}
        ready={snapshot.connection === "ready"}
        onPlay={(uris, startUri) => run(engine?.playTracks(uris, startUri))}
        onQueue={(uri) => run(engine?.enqueue(uri))}
        onOpenSettings={() => go({ name: "settings" })}
        onOpenSpotify={openSpotify}
      />
    );
  } else if (route.name === "explore" || route.name === "library" || route.name === "album" || route.name === "artist" || route.name === "playlist") {
    screen = catalog ? (
      <Browse
        route={route}
        catalog={catalog}
        currentUri={track?.id}
        canGoBack={history.length > 0}
        onBack={back}
        onOpen={(next) => go(next)}

        onPlayTracks={(uris, startUri) => void run(engine?.playTracks(uris, startUri))}
        onPlayContext={(uri) => void run(engine?.playContext(uri))}
        onQueue={(uri) => void run(engine?.enqueue(uri))}
        shelfSettings={shelfSettings}
        onShelfTrack={(item: ShelfItem) => setShelfPreview({
          previousId: track?.id ?? null,
          track: {
            id: item.uri ?? item.id,
            title: item.name,
            artist: item.by,
            album: item.name,
            artworkUrl: item.image,
            durationMs: 0,
          },
        })}
      />
    ) : (
      <section className="page">
        <h1>{NAV.find((item) => item.route.name === route.name)?.label ?? "Library"}</h1>
        <p>Connect Spotify to see your music here.</p>
        <button className="key primary" onClick={() => setRoute({ name: "settings" })}>
          Set up Spotify
        </button>
      </section>
    );
  } else {
    screen = (
      <NowPlaying

        track={shelfPreview?.track ?? track}
        playing={shelfPreview ? true : playing}
        position={shelfPreview ? 0 : position}
        duration={shelfPreview?.track.durationMs ?? duration}
        snapshot={snapshot}
        engine={engine}
        draft={draft}
        setDraft={setDraft}
        run={run}
        toggle={toggle}
      />
    );
  }

  const status = (() => {
    switch (snapshot.connection) {

      case "ready":
        return "Connected to Spotify";
      case "connecting":
        return "Starting Cassette's player…";
      case "authorizing":
        return "Waiting for Spotify sign-in…";
      case "signed-out":
        return "Not connected";
      case "error":
        return "Player problem";
      case "unconfigured":
        return "Not set up";
    }
  })();

  return (

    <div className="shell">
      <header>
        <span className="brand">cassette</span>
        <nav aria-label="Main">
          {NAV.map((item) => (
            <button
              key={item.label}
              aria-current={route.name === item.route.name ? "page" : undefined}
              onClick={() => go(item.route)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <p role="status">{status}</p>
      </header>


      {(notice || snapshot.message) && (
        <p className="error" role="alert">
          {notice || snapshot.message}
        </p>
      )}

      <main>
        <div className="view" key={routeKey(route)}>
          {screen}
        </div>
      </main>
    </div>
  );
}
