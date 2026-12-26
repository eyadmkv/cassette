import { useState } from "react";
import { getClientId, login, redirect, rightOrigin, setClientId } from "./lib/spotify";

export function Settings({ live, onDisconnect, onError }: { live: boolean; onDisconnect: () => void; onError: (m: string) => void }) {
  const [id, setId] = useState(getClientId);
  const [note, setNote] = useState("");
  const valid = /^[0-9a-f]{32}$/i.test(id.trim());

  const save = () => {
    try {
      setClientId(id.trim());
      setNote("Saved on this computer.");
    } catch {
      setNote("Couldn’t save. Storage is unavailable.");
    }
  };

  return (
    <section className="page">
      <h1>Settings</h1>
      <div className="panel">
        <h2>Spotify setup</h2>
        <ol>
          <li>Open developer.spotify.com/dashboard, sign in and create an app. Choose “Web API”.</li>
          <li>Add this Redirect URI exactly: <code>{redirect}</code></li>
          <li>Copy the app’s Client ID and paste it below. Leave the Client Secret where it is; Cassette never needs it.</li>
          <li>Open Spotify on this computer and play any song once.</li>
          <li>Press Connect. You need Spotify Premium.</li>
        </ol>
        <label htmlFor="client">Client ID</label>
        <div className="row">
          <input id="client" value={id} spellCheck={false} autoComplete="off" onChange={(e) => { setId(e.target.value); setNote(""); }} />
          <button className="key" disabled={!valid} onClick={save}>Save</button>
        </div>
        <p role="status">{id && !valid ? "A Client ID is 32 letters and numbers." : note}</p>
        {live ? (
          <button className="key primary" onClick={onDisconnect}>Disconnect</button>
        ) : (
          <button className="key primary" disabled={!rightOrigin || getClientId() === ""} onClick={() => login().catch((e: Error) => onError(e.message))}>Connect</button>
        )}
        {!rightOrigin && <p>Connecting works only when the app runs with “npm run tauri dev”.</p>}
      </div>
      <div className="panel">
        <h2>Keyboard shortcuts</h2>
        <p>Space: play or pause. Ctrl + Left or Right: previous or next track.</p>
      </div>
    </section>
  );
}
