import { useEffect, useState } from "react";
import type { Catalog } from "./lib/spotify/catalog";
import type { Album, Artist, Playlist } from "./lib/spotify/types";
import type { Track } from "./lib/playback";
import type { Route } from "./App";
import { TrackList } from "./TrackList";
import { formatRelease, plural } from "./lib/format";

type Load<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "error"; message: string };

/** Load once per key, and drop the answer if the key changed while in flight. */
function useLoad<T>(key: string, load: () => Promise<T>): Load<T> {
  const [result, setResult] = useState<{ key: string; value: Load<T> }>({
    key,
    value: { state: "loading" },
  });
  useEffect(() => {
    let live = true;
    setResult({ key, value: { state: "loading" } });
    load().then(
      (data) => live && setResult({ key, value: { state: "ready", data } }),
      (error: Error) => live && setResult({ key, value: { state: "error", message: error.message } }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return result.key === key ? result.value : { state: "loading" };
}

function Card({
  image,
  title,
  subtitle,
  onOpen,
  onPlay,
}: {
  image?: string;
  title: string;
  subtitle: string;
  onOpen: () => void;
  onPlay?: () => void;
}) {
  return (
    <article className="card">
      <button className="card-open" onClick={onOpen}>
        {image ? <img src={image} alt="" /> : <span className="card-blank" />}
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </button>
      {onPlay && (
        <button className="key small" onClick={onPlay}>
          Play
        </button>
      )}
    </article>
  );
}

export function Browse({
  route,
  catalog,
  currentUri,
  canGoBack,
  onBack,
  onOpen,
  onPlayTracks,
  onPlayContext,
  onQueue,
}: {
  route: Route;
  catalog: Catalog;
  currentUri?: string;
  canGoBack: boolean;
  onBack: () => void;
  onOpen: (route: Route) => void;
  onPlayTracks: (uris: string[], startUri?: string) => void;
  onPlayContext: (uri: string) => void;
  onQueue: (uri: string) => void;
}) {
  const [tab, setTab] = useState<"Playlists" | "Albums" | "Artists" | "Liked">("Playlists");

  if (route.name === "explore") {
    return (
      <section className="page">
        <h1>Explore</h1>
        <ExploreSection title="Your heavy rotation" catalog={catalog} loader={() => catalog.topTracks()} currentUri={currentUri} onPlayTracks={onPlayTracks} />
        <ExploreSection title="Recently played" catalog={catalog} loader={() => catalog.recentlyPlayed()} currentUri={currentUri} onPlayTracks={onPlayTracks} />
      </section>
    );
  }

  const shared: DetailProps = {
    catalog,
    currentUri,
    canGoBack,
    onBack,
    onOpen,
    onPlayTracks,
    onPlayContext,
    onQueue,
  };
  if (route.name === "album") return <AlbumView id={route.id} {...shared} />;
  if (route.name === "artist") return <ArtistView id={route.id} {...shared} />;
  if (route.name === "playlist") return <PlaylistView id={route.id} {...shared} />;

  return (
    <section className="page">
      <h1>Library</h1>
      <div className="tabs" role="tablist" aria-label="Library section">
        {(["Playlists", "Albums", "Artists", "Liked"] as const).map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name === "Liked" ? "Liked songs" : name}
          </button>
        ))}
      </div>
      {tab === "Playlists" && <PlaylistShelf catalog={catalog} onOpen={onOpen} onPlayContext={onPlayContext} />}
      {tab === "Albums" && <AlbumShelf catalog={catalog} onOpen={onOpen} onPlayContext={onPlayContext} />}
      {tab === "Artists" && <ArtistShelf catalog={catalog} onOpen={onOpen} onPlayContext={onPlayContext} />}
      {tab === "Liked" && (
        <LikedTracks catalog={catalog} currentUri={currentUri} onPlayTracks={onPlayTracks} onQueue={onQueue} />
      )}
    </section>
  );
}

function ExploreSection({
  title,
  catalog,
  loader,
  currentUri,
  onPlayTracks,
}: {
  title: string;
  catalog: Catalog;
  loader: () => Promise<{ items: Track[] }>;
  currentUri?: string;
  onPlayTracks: (uris: string[], startUri?: string) => void;
}) {
  const loaded = useLoad(title + catalog.constructor.name, () => loader());
  return (
    <>
      <h2>{title}</h2>
      {loaded.state === "loading" && <p role="status">Loading…</p>}
      {loaded.state === "error" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "ready" && (
        <TrackList
          tracks={loaded.data.items}
          currentUri={currentUri}
          onPlay={(tracks, startUri) => onPlayTracks(tracks.map((t) => t.id), startUri)}
        />
      )}
    </>
  );
}

function PlaylistShelf({
  catalog,
  onOpen,
  onPlayContext,
}: {
  catalog: Catalog;
  onOpen: (route: Route) => void;
  onPlayContext: (uri: string) => void;
}) {
  const loaded = useLoad("library:playlists", () => catalog.playlists());
  if (loaded.state === "loading") return <p role="status">Loading your playlists…</p>;
  if (loaded.state === "error") return <p role="alert">{loaded.message}</p>;
  if (!loaded.data.items.length) return <p>No playlists yet.</p>;
  return (
    <div className="cards">
      {loaded.data.items.map((playlist: Playlist) => (
        <Card
          key={playlist.id}
          image={playlist.image}
          title={playlist.name}
          subtitle={
            playlist.owner
              ? `By ${playlist.owner}${playlist.trackCount ? ` · ${plural(playlist.trackCount, "track")}` : ""}`
              : "Playlist"
          }
          onOpen={() => onOpen({ name: "playlist", id: playlist.id })}
          onPlay={() => onPlayContext(playlist.uri)}
        />
      ))}
    </div>
  );
}

function AlbumShelf({
  catalog,
  onOpen,
  onPlayContext,
}: {
  catalog: Catalog;
  onOpen: (route: Route) => void;
  onPlayContext: (uri: string) => void;
}) {
  const loaded = useLoad("library:albums", () => catalog.savedAlbums());
  if (loaded.state === "loading") return <p role="status">Loading your albums…</p>;
  if (loaded.state === "error") return <p role="alert">{loaded.message}</p>;
  if (!loaded.data.items.length) return <p>No saved albums yet.</p>;
  return (
    <div className="cards">
      {loaded.data.items.map((album: Album) => (
        <Card
          key={album.id}
          image={album.image}
          title={album.name}
          subtitle={[album.artists, formatRelease(album.releaseDate, album.releasePrecision)]
            .filter(Boolean)
            .join(" · ")}
          onOpen={() => onOpen({ name: "album", id: album.id })}
          onPlay={() => onPlayContext(album.uri)}
        />
      ))}
    </div>
  );
}

function ArtistShelf({
  catalog,
  onOpen,
  onPlayContext,
}: {
  catalog: Catalog;
  onOpen: (route: Route) => void;
  onPlayContext: (uri: string) => void;
}) {
  const loaded = useLoad("library:artists", () => catalog.followedArtists());
  if (loaded.state === "loading") return <p role="status">Loading your artists…</p>;
  if (loaded.state === "error") return <p role="alert">{loaded.message}</p>;
  if (!loaded.data.items.length) return <p>You are not following any artists yet.</p>;
  return (
    <div className="cards">
      {loaded.data.items.map((artist: Artist) => (
        <Card
          key={artist.id}
          image={artist.image}
          title={artist.name}
          subtitle="Artist"
          onOpen={() => onOpen({ name: "artist", id: artist.id })}
          onPlay={() => onPlayContext(artist.uri)}
        />
      ))}
    </div>
  );
}

function LikedTracks({
  catalog,
  currentUri,
  onPlayTracks,
  onQueue,
}: {
  catalog: Catalog;
  currentUri?: string;
  onPlayTracks: (uris: string[], startUri?: string) => void;
  onQueue: (uri: string) => void;
}) {
  const loaded = useLoad("library:liked", () => catalog.likedTracks());
  if (loaded.state === "loading") return <p role="status">Loading your saved songs…</p>;
  if (loaded.state === "error") return <p role="alert">{loaded.message}</p>;
  return (
    <>
      <TrackList
        tracks={loaded.data.items}
        currentUri={currentUri}
        onPlay={(tracks, startUri) => onPlayTracks(tracks.map((t) => t.id), startUri)}
        onQueue={onQueue}
      />
      {loaded.data.total > loaded.data.items.length && (
        <p className="muted">
          Showing the first {loaded.data.items.length} of {loaded.data.total} saved songs.
        </p>
      )}
    </>
  );
}

type DetailProps = {
  catalog: Catalog;
  currentUri?: string;
  canGoBack: boolean;
  onBack: () => void;
  onOpen: (route: Route) => void;
  onPlayTracks: (uris: string[], startUri?: string) => void;
  onPlayContext: (uri: string) => void;
  onQueue: (uri: string) => void;
};

function AlbumView({
  id,
  catalog,
  currentUri,
  canGoBack,
  onBack,
  onPlayContext,
  onPlayTracks,
  onQueue,
}: DetailProps & { id: string }) {
  const loaded = useLoad(`album:${id}`, async () => {
    const [album, tracks] = await Promise.all([catalog.album(id), catalog.albumTracks(id)]);
    return { album, tracks };
  });
  if (loaded.state === "loading") return <section className="page"><p role="status">Loading the album…</p></section>;
  if (loaded.state === "error") return <section className="page"><p role="alert">{loaded.message}</p></section>;
  const { album, tracks } = loaded.data;
  if (!album) return <section className="page"><p>That album is not available.</p></section>;
  return (
    <section className="page detail">
      <Header canGoBack={canGoBack} onBack={onBack} />
      <div className="detail-grid">
        <aside>
          {album.image && <img src={album.image} alt="" />}
          <h2 dir="auto">{album.name}</h2>
          <p>{album.artists}</p>
          <p className="muted">
            {[album.albumType, formatRelease(album.releaseDate, album.releasePrecision), album.totalTracks ? plural(album.totalTracks, "track") : undefined]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <button className="key primary" onClick={() => onPlayContext(album.uri)}>
            Play album
          </button>
        </aside>
        <div>
          <TrackList
            tracks={tracks.items}
            currentUri={currentUri}
            onPlay={(list, startUri) => onPlayTracks(list.map((t) => t.id), startUri)}
            onQueue={onQueue}
          />
        </div>
      </div>
    </section>
  );
}

function ArtistView({ id, catalog, currentUri, canGoBack, onBack, onOpen, onPlayContext }: DetailProps & { id: string }) {
  const loaded = useLoad(`artist:${id}`, async () => {
    const [artist, albums] = await Promise.all([catalog.artist(id), catalog.artistAlbums(id)]);
    return { artist, albums };
  });
  if (loaded.state === "loading") return <section className="page"><p role="status">Loading the artist…</p></section>;
  if (loaded.state === "error") return <section className="page"><p role="alert">{loaded.message}</p></section>;
  const { artist, albums } = loaded.data;
  if (!artist) return <section className="page"><p>That artist is not available.</p></section>;
  return (
    <section className="page detail">
      <Header canGoBack={canGoBack} onBack={onBack} />
      <div className="detail-grid">
        <aside>
          {artist.image && <img src={artist.image} alt="" />}
          <h2 dir="auto">{artist.name}</h2>
          <p className="muted">
            {artist.genres.length ? artist.genres.slice(0, 3).join(", ") : "Artist"}
            {typeof artist.popularity === "number" ? ` · popularity ${artist.popularity}` : ""}
          </p>
          <button className="key primary" onClick={() => onPlayContext(artist.uri)}>
            Play artist
          </button>
        </aside>
        <div>
          <h2>Albums and singles</h2>
          {!albums.items.length && <p>Nothing to show here.</p>}
          <div className="cards">
            {albums.items.map((album) => (
              <Card
                key={album.id}
                image={album.image}
                title={album.name}
                subtitle={[album.albumType, formatRelease(album.releaseDate, album.releasePrecision)]
                  .filter(Boolean)
                  .join(" · ")}
                onOpen={() => onOpen({ name: "album", id: album.id })}
                onPlay={() => onPlayContext(album.uri)}
              />
            ))}
          </div>
          {currentUri && <p className="sr-only">A track from this artist may be playing.</p>}
        </div>
      </div>
    </section>
  );
}

function PlaylistView({ id, catalog, currentUri, canGoBack, onBack, onPlayTracks, onPlayContext, onQueue }: DetailProps & { id: string }) {
  const loaded = useLoad(`playlist:${id}`, async () => {
    const [playlist, tracks] = await Promise.all([catalog.playlist(id), catalog.playlistTracks(id)]);
    return { playlist, tracks };
  });
  if (loaded.state === "loading") return <section className="page"><p role="status">Loading the playlist…</p></section>;
  if (loaded.state === "error") return <section className="page"><p role="alert">{loaded.message}</p></section>;
  const { playlist, tracks } = loaded.data;
  if (!playlist) return <section className="page"><p>That playlist is not available.</p></section>;
  const shuffle = () => {
    const uris = tracks.items.map((track) => track.id);
    for (let i = uris.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [uris[i], uris[j]] = [uris[j], uris[i]];
    }
    if (uris.length) onPlayTracks(uris, uris[0]);
  };
  return (
    <section className="page detail">
      <Header canGoBack={canGoBack} onBack={onBack} />
      <div className="detail-grid">
        <aside>
          {playlist.image && <img src={playlist.image} alt="" />}
          <h2 dir="auto">{playlist.name}</h2>
          <p className="muted">
            {[playlist.owner ? `By ${playlist.owner}` : undefined, playlist.trackCount ? plural(playlist.trackCount, "track") : undefined]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {playlist.description && <p className="description">{playlist.description}</p>}
          <div className="row">
            <button className="key primary" onClick={() => onPlayContext(playlist.uri)}>
              Play
            </button>
            <button className="key" disabled={!tracks.items.length} onClick={shuffle}>
              Shuffle
            </button>
          </div>
        </aside>
        <div>
          <TrackList
            tracks={tracks.items}
            currentUri={currentUri}
            onPlay={(list, startUri) => onPlayTracks(list.map((t) => t.id), startUri)}
            onQueue={onQueue}
          />
          {tracks.total > tracks.items.length && (
            <p className="muted">
              Showing the first {tracks.items.length} of {tracks.total} tracks.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Header({ canGoBack, onBack }: { canGoBack: boolean; onBack: () => void }) {
  return (
    <div className="detail-head">
      <button className="key small" onClick={onBack} disabled={!canGoBack}>
        Back
      </button>
    </div>
  );
}
