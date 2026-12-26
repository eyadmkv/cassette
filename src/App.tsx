import { useState } from "react";

const tracks = [
  { title: "Roads", artist: "Portishead", album: "Dummy", tone: "#94745d" },
  { title: "Fade Into You", artist: "Mazzy Star", album: "So Tonight That I Might See", tone: "#6f7970" },
  { title: "Space Song", artist: "Beach House", album: "Depression Cherry", tone: "#965e59" }
];

export default function App() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const track = tracks[index];

  function changeTrack(direction: number) {
    setIndex((value) => (value + direction + tracks.length) % tracks.length);
    setPlaying(true);
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-icon">◉</span><span>cassette</span></div>
        <p className="nav-label">YOUR SPACE</p>
        <nav>
          <button className="nav-link selected">◫ <span>Now playing</span></button>
          <button className="nav-link">▤ <span>Mixtapes</span><small>04</small></button>
          <button className="nav-link">◉ <span>Albums</span></button>
          <button className="nav-link">♧ <span>Artists</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="connection"><i /> <div><strong>Demo mode</strong><span>Spotify not connected</span></div></div>
          <div className="version">CASSETTE DESKTOP <span>0.1.0</span></div>
        </div>
      </aside>
      <section className="main-panel">
        <header className="topbar"><span>COLLECTION <b>/</b> NOW PLAYING</span><small><i /> LOCAL PREVIEW</small></header>
        <div className="content">
          <div className="heading"><div><p>THE DECK IS YOURS</p><h1>Now playing.</h1><span>A little room for the music you keep coming back to.</span></div><small>EST. MMXXVI<br />PERSONAL EDITION</small></div>
          <div className="player-grid">
            <section className="deck">
              <div className="deck-line"><span>DECK 01</span><span>STEREO · DOLBY NR</span></div>
              <div className="cassette-stage">
                <div className={"cassette" + (playing ? " playing" : "")}>
                  <div className="label">
                    <div className="label-top"><span>CASSETTE</span><span>TYPE I · NORMAL</span></div>
                    <h2>{track.title}</h2><p>{track.artist}</p>
                    <div className="label-bottom"><span>SIDE A</span><span>90 MIN</span></div>
                  </div>
                  <div className="tape-window"><div className="reel"><i /><i /><i /></div><div className="tape-strip" /><div className="reel"><i /><i /><i /></div></div>
                  <div className="tape-foot"><span>C-90</span><span>HIGH BIAS</span></div>
                </div>
              </div>
              <div className="readout"><i /> {playing ? "PLAYING" : "STOPPED"} <span>/ SIDE A</span><small>00:00 / 05:02</small></div>
              <div className="controls">
                <button aria-label="Previous track" onClick={() => changeTrack(-1)}>◀|</button>
                <button className="play" aria-label={playing ? "Pause" : "Play"} onClick={() => setPlaying((value) => !value)}>{playing ? "Ⅱ" : "▶"}</button>
                <button aria-label="Next track" onClick={() => changeTrack(1)}>|▶</button>
              </div>
              <div className="control-labels"><span>REW</span><span>PLAY / PAUSE</span><span>FF</span></div>
            </section>
            <aside className="track-panel">
              <div className="panel-label">NOW ON THE TAPE <span>NO. 01</span></div>
              <div className="artwork" style={{ background: "linear-gradient(145deg, " + track.tone + ", #302b27)" }}><span>{track.artist.charAt(0)}</span><small>CASSETTE ARCHIVE</small></div>
              <p className="track-overline">SIDE A · TRACK 01</p><h2>{track.title}</h2><p className="artist">{track.artist}</p><p className="album">{track.album}</p>
              <div className="details"><span>FORMAT</span><b>DEMO RECORDING</b><span>PLAYBACK</span><b>LOCAL PREVIEW</b><span>SOURCE</span><b>NOT CONNECTED</b></div>
            </aside>
          </div>
          <footer><span>MADE FOR LISTENING, NOT SCROLLING.</span><span>ANALOG FEEL. DIGITAL CONVENIENCE.</span></footer>
        </div>
      </section>
    </main>
  );
}
