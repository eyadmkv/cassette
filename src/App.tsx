import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Browse } from "./Browse";
import { Explore } from "./Explore";
import { Search } from "./Search";
import { Settings } from "./Settings";
import { Setup } from "./Setup";
import { createSession } from "./lib/session";
import { deckView, isTaken, toggleDeck, type ShelfPreview } from "./lib/deck-view";
import { clearResume, readResume, readResumeEnabled, saveResume, writeResumeEnabled } from "./lib/resume";
import { NowPlaying } from "./NowPlaying";
import { isTauri, openExternal } from "./lib/native";
import { createUpdater, tauriBackend, type UpdateState } from "./lib/update";
import { actionErrorMessage } from "./lib/action-error";
import type { AuthState } from "./lib/session";
import type { PlaybackSnapshot } from "./lib/playback";
import type { ShelfItem } from "./Shelf";
import { emptySnapshot, fillTrackFields } from "./lib/playback";
import { readShelfSettings, writeShelfSettings, type ShelfSettings } from "./lib/shelf-settings";
import { markWindowHidden, watchWindowVisibility, windowIsHidden } from "./lib/window-visibility";
import { attachMediaActions, syncMediaSession } from "./lib/media-session";
import { shortcutFor } from "./lib/shortcuts";
import { reportPlaying } from "./lib/tray";
import { broadcastMiniState, onMiniAction, readThemeTokens, type MiniAction } from "./lib/mini-bridge";
import { holdChannel } from "./lib/shell-actions";
import { applyTheme, readTheme, resolveTheme, systemPrefersDark, watchSystemTheme, writeTheme, type ThemeChoice } from "./lib/theme";
import { onTaskbarAction, publishTaskbarRow, sameTaskbarRow, taskbarRow, type TaskbarRow } from "./lib/taskbar";
import { createLocalEngine, toLocalId } from "./lib/local/engine";
import { createRoutedEngine } from "./lib/local/routed";
import { fileUrl } from "./lib/local/library";
import { readAlbumTracks } from "./lib/local/client";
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
  | { name: "album"; id: string; local?: boolean }
  | { name: "artist"; id: string }
  | { name: "playlist"; id: string };

/** The app's tabs, in the app's order. Exported because the screenshot harness draws the same
    header and must draw these five in this order; one list, two consumers. */
export const NAV: { label: string; route: Route }[] = [
  { label: "Now playing", route: { name: "now" } },
  { label: "Explore", route: { name: "explore" } },
  { label: "Search", route: { name: "search" } },
  { label: "Library", route: { name: "library" } },
  { label: "Settings", route: { name: "settings" } },
];

const RELEASES_URL = "https://github.com/eyadmkv/cassette/releases/latest";

const routeKey = (route: Route): string =>

  "id" in route ? `${route.name}:${route.id}` : route.name;

export default function App() {
  const session = useMemo(() => createSession(), []);
  const [auth, setAuth] = useState<AuthState>({ phase: "unconfigured", clientId: "" });
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(emptySnapshot);
  const [shelfPreview, setShelfPreview] = useState<ShelfPreview | null>(null);
  const [resumed, setResumed] = useState<ShelfPreview | null>(null);
  const [saved] = useState(() => readResume());
  const [resumeOn, setResumeOn] = useState(() => readResumeEnabled());
  const [route, setRoute] = useState<Route>(() => saved?.route ?? { name: "now" });
  const [history, setHistory] = useState<Route[]>([]);
  const [notice, setNotice] = useState<string>("");
  const [shelfSettings, setShelfSettings] = useState<ShelfSettings>(() => readShelfSettings());
  const [theme, setTheme] = useState<ThemeChoice>(() => readTheme());
  const [discord, setDiscord] = useState<DiscordSettings>(() => readDiscordSettings());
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

  // A minimised window keeps its renderer alive, so nothing in it should be animating: the
  // attribute is what the stylesheet's pause rule watches.
  useEffect(() => {
    const root = document.documentElement;
    markWindowHidden(root.dataset, windowIsHidden());
    return watchWindowVisibility((hidden) => markWindowHidden(root.dataset, hidden));
  }, []);

  // The room's light. An explicit choice is applied once; "system" also listens, so a machine that
  // turns over at dusk takes the app with it instead of waiting for the next launch.
  useEffect(() => {
    const apply = () => applyTheme(resolveTheme(theme, systemPrefersDark()));
    apply();
    if (theme !== "system") return;
    return watchSystemTheme(apply);
  }, [theme]);

  const updateTheme = useCallback((next: ThemeChoice) => {
    setTheme(next);
    writeTheme(next);
  }, []);

  // The system's own media controls read the session, not the window, so they
  // are driven from the snapshot every engine publishes.
  useEffect(() => {
    syncMediaSession(snapshot);
  }, [snapshot]);

  // The native side decides what closing the window does, so it is told whether anything is
  // playing: a close while the tape is stopped should not warn anyone about losing music.
  useEffect(() => {
    void reportPlaying(snapshot.playing);
  }, [snapshot.playing]);


  // Off until someone turns it on, and out of the playback path entirely: the
  // engine never waits on Discord, and a failure there changes nothing audible.
  useEffect(() => {
    presence.setEnabled(discord.enabled);
  }, [presence, discord.enabled]);

  useEffect(() => {
    presence.sync(snapshot);
  }, [presence, snapshot]);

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

  // The files on this computer play through an engine of their own, and the app still holds one
  // boundary: the routed engine sends a `local:` id to this computer and everything else to
  // Spotify. It is built here rather than in the session because local playback needs no account,
  // so it has to exist before anything is connected and keep working if nothing ever is.
  const localEngine = useMemo(
    () =>
      createLocalEngine({
        url: fileUrl,
        artwork: (track) => (track.artwork ? fileUrl(track.artwork) : undefined),
        storage: typeof window === "undefined" ? undefined : window.localStorage,
        loadAlbum: (albumKey) => readAlbumTracks(albumKey),
      }),
    [],
  );
  const engine = useMemo(
    () => createRoutedEngine(() => session.getPlaybackEngine(), localEngine),
    [session, localEngine],
  );
  const catalog = session.getCatalog();

  // The heart on the deck is the same control as the one on a row: the same state, the same two
  // calls, the same message when a save is refused. A file on this computer has no saved state to
  // ask about, so it gets no heart rather than a disabled one.
  const nowId = snapshot.track?.id;
  const nowIsSpotify = Boolean(nowId && nowId.startsWith("spotify:track:"));
  const [savedNow, setSavedNow] = useState<boolean | null>(null);
  useEffect(() => {
    if (!catalog || !nowId || !nowIsSpotify) {
      setSavedNow(null);
      return;
    }
    let live = true;
    setSavedNow(null);
    void catalog
      .savedTracks([nowId])
      .then((flags) => {
        if (live) setSavedNow(flags[0] === true);
      })
      .catch(() => {
        // A failed read is "not known", which the heart already knows how to say.
        if (live) setSavedNow(null);
      });
    return () => {
      live = false;
    };
  }, [catalog, nowId, nowIsSpotify]);
  const toggleSavedNow = useCallback(
    (next: boolean) => {
      if (!catalog || !nowId || !nowIsSpotify) return;
      setSavedNow(next);
      const request = next ? catalog.saveTrack(nowId) : catalog.unsaveTrack(nowId);
      void request.catch((error: Error) => {
        setSavedNow(!next);
        setNotice(actionErrorMessage(error));
      });
    },
    [catalog, nowId, nowIsSpotify],
  );

  const updateShelfSettings = useCallback((next: ShelfSettings) => {
    setShelfSettings(next);
    writeShelfSettings(next);
  }, []);

  const updateDiscord = (next: DiscordSettings) => {
    setDiscord(next);
    writeDiscordSettings(next);
  };

  const run = useCallback(async (action: Promise<unknown> | undefined) => {
    if (!action) return;
    try {
      await action;
      setNotice("");
    } catch (error) {

      setNotice(actionErrorMessage(error));
      setShelfPreview(null);
    }
  }, []);

  // The hardware keys arrive through the media session Windows already drives, so they are wired
  // to the same engine commands the transport buttons use rather than to a global shortcut.
  const mediaActions = useMemo(
    () => ({
      play: () => void run(engine?.play()),
      pause: () => void run(engine?.pause()),
      next: () => void run(engine?.next()),
      previous: () => void run(engine?.previous()),
      stop: () => void run(engine?.pause()),
    }),
    [engine, run],
  );
  useEffect(() => {
    attachMediaActions(mediaActions);
  }, [mediaActions]);

  const openInBrowser = useCallback(async (url: string) => {
    if (isTauri()) {
      await run(openExternal(url));
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }, [run]);

  const openReleases = useCallback(async () => {
    await openInBrowser(RELEASES_URL);
  }, [openInBrowser]);

  // A saved page that no longer loads is cleared once, so the failure is a one-time event
  // rather than something that greets him on every launch until he plays something else.
  const onUnavailable = useCallback(() => {
    if (saved && routeKey(saved.route) === routeKey(route)) clearResume();
  }, [saved, route]);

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

  const track = snapshot.track;
  const taken = shelfPreview !== null && isTaken(shelfPreview, snapshot);
  useEffect(() => {
    if (!shelfPreview) return;
    if (taken) {
      setShelfPreview(null);
      return;
    }
    const timer = window.setTimeout(() => setShelfPreview(null), 12000);
    return () => window.clearTimeout(timer);
  }, [shelfPreview, taken, track]);
  // Bring back the tape that was left on the deck, once there is a session to show it
  // with. Nothing starts: this is a preview, the same way a pulled tape is.
  useEffect(() => {
    if (!resumeOn || auth.phase !== "ready" || !saved?.track) return;
    setResumed({ track: saved.track, previousId: null, positionMs: saved.positionMs });
  }, [auth.phase, resumeOn, saved]);

  // The engine taking over replaces the restored tape, exactly as it does a pulled one.
  useEffect(() => {
    if (!resumed) return;
    if (snapshot.track || snapshot.playing) setResumed(null);
  }, [resumed, snapshot.track, snapshot.playing]);

  // A session that is gone takes the saved tape with it.
  useEffect(() => {
    if (auth.phase !== "signed-out") return;
    setResumed(null);
    clearResume();
  }, [auth.phase]);

  // What the next launch should find: the page, the tape and how far in it was.
  const latest = useRef({ route, track: snapshot.track, positionMs: snapshot.positionMs, resumed });
  useEffect(() => {
    latest.current = { route, track: snapshot.track, positionMs: snapshot.positionMs, resumed };
  }, [route, snapshot.track, snapshot.positionMs, resumed]);
  useEffect(() => {
    if (!resumeOn) return;
    // saveResume asks the switch again, so a cleanup that runs after the switch was
    // turned off cannot write the entry back.
    const remember = () => {
      const now = latest.current;
      // A restored tape's extra fields (isrc, disc number, popularity, web URL) survive
      // the save even when the engine's first report of the same track is thinner.
      const track = fillTrackFields(now.track, now.resumed?.track) ?? now.resumed?.track ?? null;
      const positionMs = now.track ? now.positionMs : now.resumed?.positionMs ?? 0;
      saveResume({ route: now.route, track, positionMs, savedAt: Date.now() });
    };
    const timer = window.setInterval(remember, 15_000);
    window.addEventListener("pagehide", remember);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", remember);
      remember();
    };
  }, [resumeOn]);

  // The restored tape continues from where it was left. The engine decides when it has
  // the track, so this waits for the snapshot to name it and seeks once, then forgets.
  const pendingSeek = useRef<{ id: string; positionMs: number } | null>(null);
  useEffect(() => {
    const pending = pendingSeek.current;
    if (!pending || !engine) return;
    if (snapshot.track?.id !== pending.id) return;
    pendingSeek.current = null;
    void run(engine.seek(pending.positionMs));
  }, [snapshot.track, engine, run]);

  const shown = resumed ?? shelfPreview;
  const deck = useMemo(() => deckView(shown, snapshot, draft), [shown, snapshot, draft]);

  const toggle = useCallback(() => {
    if (!engine) return;
    const tape = resumed && deck.pulled ? resumed : null;
    const resumeFrom = tape?.positionMs ?? 0;
    if (!tape || resumeFrom <= 0) {
      void run(toggleDeck(engine, deck));
      return;
    }
    // Start the tape and let the snapshot say when the engine has it; the seek lands in
    // the effect above, once, rather than on a guessed timer.
    pendingSeek.current = { id: tape.track.id, positionMs: resumeFrom };
    // The restored tape is one track, so it goes in uris: as a context_uri Spotify rejects it
    // with 400 "Non supported context uri" and the tape never starts.
    void run(engine.playTracks([tape.track.id]));
  }, [engine, deck, resumed, run]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;

      const busy =
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, button, [contenteditable='true'], [role='slider']");
      if (busy) return;
      // The keys are a table, and Settings prints that same table, so a key cannot change in one
      // place and be described wrongly in the other.
      const shortcut = shortcutFor(event);
      if (!shortcut) return;
      event.preventDefault();
      if (shortcut.id === "toggle") {
        if (!event.repeat) toggle();
        return;
      }
      if (shortcut.id === "previous") {
        void run(engine?.previous());
        return;
      }
      void run(engine?.next());
    };
    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, run, engine]);

  useEffect(() => {
    if (!track) return;
    if (trackAnnouncement.current === track.id) return;
    trackAnnouncement.current = track.id;
  }, [track]);

  // What the tray window is told. One function, because it answers two callers: the change that
  // just happened, and a popup that has opened and missed everything that came before it.
  const sendMiniState = useCallback(() => {
    void broadcastMiniState({
      track: deck.track,
      playing: deck.playing,
      pausable: deck.pausable,
      positionMs: deck.position,
      anchor: snapshot.positionAnchor ?? null,
      durationMs: deck.duration,
      shuffle: snapshot.shuffle,
      repeat: snapshot.repeat,
      ready: snapshot.connection === "ready",
      theme: readThemeTokens(),
    });
  }, [deck, snapshot]);

  // The tray window draws what is playing, so it is told whenever that changes. The anchor goes
  // with it: the tray runs the position forward itself, so nothing has to be sent per second.
  useEffect(() => {
    sendMiniState();
  }, [sendMiniState]);

  // The theme is repainted from the cover, and that happens after the track changes rather than
  // with it. Watching the root's attributes catches the repaint itself, so the tray window does
  // not sit on the previous record's colours until something else moves.
  useEffect(() => {
    let pending: number | null = null;
    const send = () => {
      pending = null;
      sendMiniState();
    };
    const observer = new MutationObserver(() => {
      if (pending !== null) window.clearTimeout(pending);
      pending = window.setTimeout(send, 150);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
    return () => {
      observer.disconnect();
      if (pending !== null) window.clearTimeout(pending);
    };
  }, [sendMiniState]);

  // One answer to a press, whichever shell it came from: the tray window and the taskbar's
  // thumbnail row both speak this vocabulary, so they cannot drift apart from the window.
  const applyShellAction = useCallback((action: MiniAction) => {
    switch (action.kind) {
      case "sync":
        // A popup that has just opened has no state: events are not replayed, and a session
        // playing steadily may not change again for minutes. Answer it now.
        sendMiniState();
        break;
      case "toggle":
        toggle();
        break;
      case "next":
        void run(engine?.next());
        break;
      case "previous":
        void run(engine?.previous());
        break;
      case "seek":
        void run(engine?.seek(action.positionMs));
        break;
      case "shuffle":
        void run(engine?.setShuffle(action.value));
        break;
      case "repeat":
        void run(engine?.setRepeat(action.value));
        break;
    }
  }, [sendMiniState, toggle, run, engine]);

  // Presses from the tray window and from the taskbar thumbnail row are answered here, because
  // the engine is here. Both channels are opened once: the handler below changes identity with the
  // deck several times a second, and re-subscribing on every change tore the channel down under a
  // press and could leave the old listener answering for good - which is what made a press arrive
  // twice, the second toggle submit a pause, and the pause cancel the command the first had just
  // started. See src/lib/shell-actions.ts.
  const shellHandler = useRef(applyShellAction);
  shellHandler.current = applyShellAction;
  useEffect(() => {
    const latest = () => shellHandler.current;
    const mini = holdChannel(onMiniAction, latest);
    const taskbar = holdChannel(onTaskbarAction, latest);
    return () => {
      mini.close();
      taskbar.close();
    };
  }, []);

  // The row is told what to draw when its shape changes, never once a second with the clock.
  const taskbar = useMemo(() => taskbarRow(snapshot), [snapshot]);
  const lastTaskbar = useRef<TaskbarRow | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    if (lastTaskbar.current && sameTaskbarRow(lastTaskbar.current, taskbar)) return;
    lastTaskbar.current = taskbar;
    void publishTaskbarRow(taskbar);
  }, [taskbar]);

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
        resume={resumeOn}
        onResumeChange={(on: boolean) => {
          setResumeOn(on);
          writeResumeEnabled(on);
          if (!on) {
            setResumed(null);
            clearResume();
          }
        }}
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
        theme={theme}
        onThemeChange={updateTheme}
        discord={discord}
        onDiscordChange={updateDiscord}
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
        onOpenSpotify={openInBrowser}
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
        canModifyLibrary={session.getCanModifyLibrary()}
        shelfSettings={shelfSettings}
        onUnavailable={onUnavailable}
        onRememberLocalTracks={(tracks) => localEngine.remember(tracks)}
        onShelfTrack={(item: ShelfItem) => setShelfPreview({
          previousId: track?.id ?? null,
          track: {
            // A local tape names its album, not a file, so its id is the album key behind the
            // local prefix and the engine asks the scan for the album's tracks when it plays.
            id: item.source === "local" ? toLocalId(item.id) : item.uri ?? item.id,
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

        {...deck}
        snapshot={snapshot}
        engine={engine}
        like={
          nowIsSpotify
            ? { saved: savedNow, canModify: session.getCanModifyLibrary(), onToggle: toggleSavedNow }
            : undefined
        }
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
      {/* Two groups, so the bar reads as brand-and-tabs on the left and status on the right
          however many spans are added later. space-between across four siblings spread them
          evenly instead, which is what put dead air between the tabs. */}
      <header>
        <div className="header-left">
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
        </div>
        {/* A readout plate rather than bare words: the keys are hardware, so the right side is
            too, and the update offer lives on it instead of floating as loose text. */}
        <div className="header-right readout">
          <p role="status">{status}</p>
          <span className="readout-seam" aria-hidden="true" />
          <span className="header-version">
            {update.phase === "available" && update.version ? (
              <button type="button" className="text" onClick={() => void openReleases()}>
                {update.version} is available
              </button>
            ) : (
              `v${__APP_VERSION__}`
            )}
          </span>
        </div>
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
