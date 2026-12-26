import { useEffect, useState } from "react";
import { Cassette } from "./Cassette";
import { Browse, views, type View } from "./Browse";
import { Settings } from "./Settings";
import type { PlaybackSnapshot } from "./lib/playback-provider";
import { createSpotify, session } from "./lib/spotify";

const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

export default function App() {
  const [source, setSource] = useState<ReturnType<typeof createSpotify> | null>(null);
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot | null>(null);
  const [view, setView] = useState<View>("Now playing");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<number | null>(null);
  const provider = source?.provider;

  useEffect(() => {
    session.then(
      (token) => { if (token) setSource(createSpotify(token, setError)); },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(() => provider?.subscribe(setSnapshot), [provider]);

  const playing = snapshot?.playing ?? false;
  const track = snapshot?.track ?? null;
  const duration = track?.durationMs ?? 0;
  const position = draft ?? snapshot?.progressMs ?? 0;
  const run = (action?: Promise<unknown>) => { setError(""); action?.catch((e: Error) => setError(e.message)); };
  const toggle = () => run(playing ? provider?.pause() : provider?.play());
  const commit = () => {
    if (draft !== null) run(provider?.seek(draft));
    setDraft(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const onControl = e.target instanceof HTMLElement && e.target.closest("input, button");
      if (e.code === "Space" && !onControl) {
        e.preventDefault();
        if (!e.repeat) toggle();
      } else if (e.ctrlKey && e.key === "ArrowLeft") run(provider?.previous());
      else if (e.ctrlKey && e.key === "ArrowRight") run(provider?.next());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  let screen;
  if (view === "Settings") {
    screen = <Settings live={Boolean(source)} onDisconnect={() => run(provider?.disconnect())} onError={setError} />;
  } else if (view !== "Now playing") {
    screen = source ? (
      <Browse view={view} library={source.library} currentId={track?.id}
        onPlay={(id, list) => { run(source.provider.playTrack(id, list)); setView("Now playing"); }}
        onQueue={(id) => source.provider.enqueue(id)} />
    ) : (
      <section className="page">
        <h1>{view}</h1>
        <p>Connect Spotify to see your music here.</p>
        <button className="key primary" onClick={() => setView("Settings")}>Set up Spotify</button>
      </section>
    );
  } else {
    screen = (
      <section className="deck" aria-label="Cassette deck">
        <div className="well"><Cassette track={track} progress={duration ? position / duration : 0} playing={playing} /></div>
        {!source ? (
          <div className="state"><button className="key primary" onClick={() => setView("Settings")}>Set up Spotify</button></div>
        ) : (<>
          <div className="timeline">
            <span className="counter">{time(position)}</span>
            <input type="range" min={0} max={duration} step={1000} value={position} disabled={!track}
              aria-label="Seek" aria-valuetext={`${time(position)} of ${time(duration)}`}
              style={{ "--fill": `${duration ? (position / duration) * 100 : 0}%` } as React.CSSProperties}
              onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
            <span className="counter">{time(duration)}</span>
          </div>
          <div className="keys">
            <button className="key" aria-pressed={snapshot?.shuffle} onClick={() => provider?.toggleShuffle()}>Shuffle</button>
            <button className="key" onClick={() => run(provider?.previous())}>Back</button>
            <button className="key primary" onClick={toggle}>{playing ? "Pause" : "Play"}</button>
            <button className="key" onClick={() => run(provider?.next())}>Next</button>
            <button className="key" aria-pressed={snapshot ? snapshot.repeat !== "off" : false} onClick={() => provider?.cycleRepeat()}>{snapshot?.repeat === "one" ? "Repeat 1" : "Repeat"}</button>
          </div>
          <div className="state">
            {track?.artworkUrl && <img src={track.artworkUrl} alt="" />}
            <p>{track ? `${track.album}, from Spotify` : "Nothing playing"}</p>
          </div>
        </>)}
      </section>
    );
  }

  return (
    <div className="shell">
      <header>
        <span className="brand">cassette</span>
        <nav aria-label="Main">
          {views.map((v) => <button key={v} aria-current={v === view ? "page" : undefined} onClick={() => setView(v)}>{v}</button>)}
        </nav>
        <p>{source ? "Connected to Spotify" : "Not connected"}</p>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <main><div className="view" key={view}>{screen}</div></main>
    </div>
  );
}
