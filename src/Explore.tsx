import { useEffect, useState } from "react";
import type { Catalog } from "./lib/spotify/catalog";
import { Artwork } from "./Artwork";
import type { Track } from "./lib/playback";
import { explain, type Notice } from "./lib/explore-notice";
import { ConnectionNotice } from "./ConnectionNotice";
import { formatTime } from "./lib/format";
import spotifyLogo from "./assets/spotify-full-logo-black.png";
import "./explore.css";

/** Spotify's guidelines cap a content set at 20 items. */
const LIMIT = 20;

type Actions = {
  currentUri?: string;
  ready: boolean;
  onPlay: (uris: string[], startUri: string) => Promise<void>;
  onQueue: (uri: string) => Promise<void>;
  onOpenSettings: () => void;
  onOpenSpotify: (url: string) => Promise<void>;

};

type State =
  | { phase: "loading" }
  | { phase: "ready"; tracks: Track[] }
  | { phase: "failed"; notice: Notice };

function Section({
  title,
  scope,
  empty,
  load,
  currentUri,
  ready,
  onPlay,
  onQueue,
  onOpenSettings,
  onOpenSpotify,
}: Actions & {
  title: string;
  scope: string;
  empty: string;
  load: (signal: AbortSignal) => Promise<{ items: Track[] }>;
}) {
  const [state, setState] = useState<State>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const what = title.toLowerCase();

  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: "loading" });
    load(controller.signal).then(

      (page) => {
        if (!controller.signal.aborted) {
          setState({ phase: "ready", tracks: page.items.slice(0, LIMIT) });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ phase: "failed", notice: explain(error, what, scope) });
        }
      },
    );
    return () => controller.abort();
    // The loader belongs to this section for its whole life; only a retry reloads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);


  const reload = () => setAttempt((value) => value + 1);
  const during = (key: string, action: Promise<void>) => {
    setPending(key);
    void action.finally(() => setPending(null));
  };
  const continueUrl = state.phase === "ready"
    ? state.tracks[state.tracks.length - 1]?.spotifyUrl
    : undefined;

  return (
    <section className="explore-set" aria-label={title}>
      <h2>{title}</h2>
      {state.phase === "loading" && <p role="status">Loading your {what}…</p>}
      {state.phase === "failed" && state.notice.connection && (
        <ConnectionNotice message={state.notice.message} onOpenSettings={onOpenSettings} />
      )}
      {state.phase === "failed" && !state.notice.connection && (
        <div role="alert">
          <p>{state.notice.message}</p>
          {state.notice.settings && (
            <button className="key" onClick={onOpenSettings}>
              Settings

            </button>
          )}
          {state.notice.retry && (
            <button className="key" onClick={reload}>
              Try again
            </button>
          )}
        </div>
      )}
      {state.phase === "ready" && !state.tracks.length && (
        <div role="status">
          <p>{empty}</p>
          <button className="key" onClick={reload}>
            Check again
          </button>
        </div>

      )}
      {state.phase === "ready" && state.tracks.length > 0 && (
        <>
          <ul className="explore-grid">
            {state.tracks.map((track, index) => {
              // The same song can be in the history twice, so the position is part of the key.
              const key = `${index}:${track.id}`;
              const uris = state.tracks.map((entry) => entry.id);
              return (
                <li key={key}>
                  <button
                    className="explore-play"
                    disabled={!ready || pending !== null}
                    aria-busy={pending === `play:${key}`}
                    aria-current={track.id === currentUri ? "true" : undefined}
                    onClick={() => during(`play:${key}`, onPlay(uris, track.id))}
                  >
                    <Artwork
                      src={track.artworkUrl}
                      loading="lazy"
                      fallback={<span className="explore-blank" />}
                    />
                    <strong dir="auto">{track.title}</strong>
                    <span dir="auto">{track.artist}</span>
                    {track.album && <span dir="auto">{track.album}</span>}
                    <span>
                      {formatTime(track.durationMs)}
                      {track.id === currentUri && " · Current track"}
                      {pending === `play:${key}` && " · Starting…"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="queue-button"
                    disabled={!ready || pending !== null}
                    aria-label={`Add ${track.title} to the queue`}
                    onClick={() => during(`queue:${key}`, onQueue(track.id))}
                  >
                    {pending === `queue:${key}` ? "Adding…" : "Queue"}
                  </button>
                </li>
              );
            })}
          </ul>
          {continueUrl && (
            <div className="explore-more">
              <a
                href={continueUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Continue exploring ${title} in Spotify`}
                onClick={(event) => {
                  event.preventDefault();
                  void onOpenSpotify(continueUrl);
                }}
              >
                <img src={spotifyLogo} alt="" />
                <span>Continue in Spotify</span>
              </a>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Explore({ catalog, ...actions }: Actions & { catalog: Catalog }) {

  return (
    <section className="page explore">
      <h1>Explore</h1>
      <p className="muted">Music information and artwork from Spotify.</p>
      {!actions.ready && (
        <p role="status">Play and Queue are off until Cassette’s player is ready.</p>
      )}
      <Section
        {...actions}
        title="Recently played"
        scope="user-read-recently-played"
        empty="Spotify returned no recently played tracks. Play something on Spotify, then check again."
        load={(signal) => catalog.recentlyPlayed(signal)}
      />
      <Section
        {...actions}

        title="Top tracks"
        scope="user-top-read"
        empty="Spotify returned no top tracks. It works them out from your listening, so check again after you have played more."
        load={(signal) => catalog.topTracks(0, signal)}
      />
    </section>
  );
}
