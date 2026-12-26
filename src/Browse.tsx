import { useEffect, useState } from "react";
import type { Library, Shelf } from "./lib/library";
import type { Track } from "./lib/playback-provider";

export const views = ["Now playing", "Explore", "Search", "Library", "Settings"] as const;
export type View = (typeof views)[number];
type Props = { view: View; library: Library; currentId?: string; onPlay: (id: string, list: Track[]) => void; onQueue: (id: string) => void };

const inks = ["#c8321f", "#1d49b8", "#0f7a5a", "#d98b0b"];

function useLoad<T>(load: () => Promise<T>, key: string) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>({ key });
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setResult({ key, data }),
      (e: Error) => live && setResult({ key, error: e.message }),
    );
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return result.key === key ? result : { key };
}

function Tape({ name, sub, image, index, current, onClick }: { name: string; sub?: string; image?: string; index: number; current?: boolean; onClick: () => void }) {
  return (
    <button className="tape" style={{ "--ink": inks[index % inks.length] } as React.CSSProperties} aria-current={current || undefined} title={name} onClick={onClick}>
      <span className="tape-label">
        {image && <img src={image} alt="" />}
        <span><strong>{name}</strong><small>{sub}</small></span>
      </span>
      <span className="tape-reels" aria-hidden="true"><i /><i /></span>
    </button>
  );
}

function Tracks({ load, id, currentId, onPlay, onQueue }: Omit<Props, "view" | "library"> & { load: () => Promise<Track[]>; id: string }) {
  const { data, error } = useLoad(load, id);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading…</p>;
  if (!data.length) return <p>No tracks here yet.</p>;
  return (
    <div className="tapes">
      {data.map((t, i) => (
        <div key={t.id + i}>
          <Tape name={t.title} sub={t.artist} image={t.artworkUrl} index={i} current={t.id === currentId} onClick={() => onPlay(t.id, data)} />
          <button className="text" onClick={() => onQueue(t.id)}>Add to queue</button>
        </div>
      ))}
    </div>
  );
}

type Play = Omit<Props, "view" | "library">;

function Playlist({ shelf, ...play }: Play & { shelf: Shelf }) {
  const { data, error } = useLoad(shelf.load, shelf.id);
  const start = (list: Track[]) => play.onPlay(list[0].id, list);
  const shuffle = (list: Track[]) => {
    const mixed = [...list];
    for (let i = mixed.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
    }
    start(mixed);
  };
  const cover = shelf.image ?? data?.[0]?.artworkUrl;
  return (
    <div className="playlist">
      <aside>
        {cover && <img src={cover} alt="" />}
        <h2 dir="auto">{shelf.name}</h2>
        <p>{data ? `${data.length} tracks` : "Loading…"}</p>
        <div className="row">
          <button className="key primary" disabled={!data?.length} onClick={() => data && start(data)}>Play</button>
          <button className="key" disabled={!data?.length} onClick={() => data && shuffle(data)}>Shuffle</button>
        </div>
      </aside>
      <div>
        {error ? <p role="alert">{error}</p> : <Tracks {...play} id={shelf.id} load={async () => data ?? []} key={data ? "ready" : "wait"} />}
      </div>
    </div>
  );
}

function Shelves({ load, id, onOpen }: { load: () => Promise<Shelf[]>; id: string; onOpen: (s: Shelf) => void }) {
  const { data, error } = useLoad(load, id);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading…</p>;
  if (!data.length) return <p>Nothing saved here yet.</p>;
  return <div className="tapes">{data.map((s, i) => <Tape key={s.id} name={s.name} image={s.image} index={i} onClick={() => onOpen(s)} />)}</div>;
}

export function Browse({ view, library, ...play }: Props) {
  const [tab, setTab] = useState("Playlists");
  const [open, setOpen] = useState<Shelf | null>(null);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => setOpen(null), [view]);
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(draft), 350);
    return () => window.clearTimeout(timer);
  }, [draft]);

  let body;
  if (view === "Explore") {
    body = (
      <>
        <h2>Your heavy rotation</h2><Tracks {...play} id="top" load={library.top} />
        <h2>Recently played</h2><Tracks {...play} id="recent" load={library.recent} />
      </>
    );
  } else if (view === "Search") {
    body = (
      <>
        <input type="search" autoFocus aria-label="Search" placeholder="Title or artist" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Tracks {...play} id={"q:" + query} load={() => library.search(query)} />
      </>
    );
  } else if (open) {
    body = (
      <>
        <button className="key" onClick={() => setOpen(null)}>Back to library</button>
        <Playlist {...play} shelf={open} />
      </>
    );
  } else {
    body = (
      <>
        <div className="tabs">
          {["Playlists", "Artists", "Liked songs"].map((x) => <button key={x} aria-pressed={x === tab} onClick={() => setTab(x)}>{x}</button>)}
        </div>
        {tab === "Liked songs"
          ? <Tracks {...play} id="liked" load={library.liked} />
          : <Shelves key={tab} id={tab} load={tab === "Artists" ? library.artists : library.playlists} onOpen={setOpen} />}
      </>
    );
  }
  return <section className="page"><h1>{view}</h1>{body}</section>;
}
