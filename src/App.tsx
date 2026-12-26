import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Browse } from "./Browse";
import { Search } from "./Search";
import { Settings } from "./Settings";
import { Setup } from "./Setup";
import { createSession } from "./lib/session";
import { NowPlaying } from "./NowPlaying";
import { isTauri } from "./lib/native";
import { createUpdater, tauriBackend, type UpdateState } from "./lib/update";
import type { AuthState } from "./lib/session";
import type { PlaybackSnapshot } from "./lib/playback";
import { emptySnapshot } from "./lib/playback";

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
  const [route, setRoute] = useState<Route>({ name: "now" });
  const [history, setHistory] = useState<Route[]>([]);
  const [notice, setNotice] = useState<string>("");
  const [draft, setDraft] = useState<number | null>(null);
  const [started, setStarted] = useState(false);
  const [update, setUpdate] = useState<UpdateState>({ phase: "idle" });
  const trackAnnouncement = useRef("");

  const updater = useMemo(
    () => createUpdater(tauriBackend, { onState: setUpdate }),

    [],
  );

  useEffect(() => session.subscribe(setAuth), [session]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    const attach = () => {
      const provider = session.getProvider();
      if (!provider) return false;
      stop = provider.provider.subscribe(setSnapshot);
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
    if (started) return;
    setStarted(true);
    void session.start();
  }, [session, started]);

  // Look for an update on launch and every few hours after that. The check never

  // installs anything, and nothing restarts the app without being asked.
  useEffect(() => {
    if (!isTauri()) return;
    updater.start();
    return () => updater.stop();
  }, [updater]);

  const provider = session.getProvider()?.provider ?? null;
  const catalog = session.getCatalog();

  const run = useCallback(async (action: Promise<unknown> | undefined) => {
    if (!action) return;
    try {
      await action;
      setNotice("");
    } catch (error) {

      setNotice(error instanceof Error ? error.message : "That did not work. Try again.");
    }
  }, []);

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
  const duration = snapshot.durationMs || track?.durationMs || 0;
  const position = draft ?? snapshot.progressMs;

  const toggle = useCallback(() => {
    if (!provider) return;
    void run(playing ? provider.pause() : provider.play());
  }, [provider, playing, run]);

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
        void run(provider?.previous());
      } else if (event.ctrlKey && event.key === "ArrowRight") {
        event.preventDefault();
        void run(provider?.next());
      }
    };
    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, run, provider]);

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
      />
    );
  } else if (route.name === "search") {
    screen = catalog ? (
      <Search
        catalog={catalog}
        currentUri={track?.id}
        onPlayTracks={(uris, startUri) => void run(provider?.playTracks(uris, startUri))}
        onPlayContext={(uri) => void run(provider?.playContext(uri))}
        onOpen={(next) => go(next)}

      />
    ) : (
      <section className="page">
        <h1>Search</h1>
        <p>Connect Spotify to search the catalogue.</p>
      </section>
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

        onPlayTracks={(uris, startUri) => void run(provider?.playTracks(uris, startUri))}
        onPlayContext={(uri) => void run(provider?.playContext(uri))}
        onQueue={(uri) => void run(provider?.enqueue(uri))}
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

        track={track}
        playing={playing}
        position={position}
        duration={duration}
        snapshot={snapshot}
        provider={provider}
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
