import { useState } from "react";
import type { AuthState } from "./lib/session";
import type { PlaybackSnapshot } from "./lib/playback";
import { clientIdPattern, redirectUri } from "./lib/spotify/auth";
import { openExternal } from "./lib/native";

const DASHBOARD = "https://developer.spotify.com/dashboard";

export function Settings({
  auth,
  snapshot,
  onSaveClientId,
  onConnect,
  onCancel,
  onDisconnect,
  onReset,
}: {
  auth: AuthState;
  snapshot: PlaybackSnapshot;
  onSaveClientId: (value: string) => Promise<boolean>;
  onConnect: () => void;
  onCancel: () => void;
  onDisconnect: () => void;
  onReset: () => void;
}) {
  const [id, setId] = useState(auth.clientId);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState<"disconnect" | "reset" | null>(null);
  const valid = clientIdPattern.test(id.trim());
  const changed = id.trim() !== auth.clientId;

  const save = async () => {
    const ok = await onSaveClientId(id);
    setNote(ok ? "Saved. Connect when you are ready." : "That is not a valid Client ID.");
  };

  const status = (() => {
    switch (snapshot.connection) {
      case "ready":
        return snapshot.deviceId
          ? "Connected. Cassette is a Spotify device."
          : "Connected, but Spotify has not registered Cassette as a device yet.";
      case "connecting":
        return "Starting Cassette's player…";
      case "authorizing":
        return "Waiting for you to finish in the browser…";
      case "error":
        return snapshot.message ?? "The player stopped.";
      case "signed-out":
        return "Not connected to Spotify.";
      case "unconfigured":
        return "No Client ID saved yet.";
    }
  })();

  return (
    <section className="page">
      <h1>Settings</h1>

      <div className="panel">
        <h2>Spotify</h2>
        <p role="status">{status}</p>

        <label htmlFor="client">Client ID</label>
        <div className="row">
          <input
            id="client"
            value={id}
            spellCheck={false}
            autoComplete="off"
            aria-describedby="client-help"
            onChange={(event) => {
              setId(event.target.value);
              setNote("");
            }}
          />
          <button className="key" disabled={!valid || !changed} onClick={() => void save()}>
            Save
          </button>
        </div>
        <p id="client-help" role="status">
          {note || (id && !valid ? "A Client ID is 32 letters and numbers." : "")}
        </p>

        <details>
          <summary>What to put in the Spotify dashboard</summary>
          <ol>
            <li>
              Open the{" "}
              <button className="text" onClick={() => void openExternal(DASHBOARD)}>
                developer dashboard
              </button>{" "}
              and open your app, or create one.
            </li>
            <li>
              Add this redirect URI exactly: <code>{redirectUri()}</code>
            </li>
            <li>
              Copy the app's <strong>Client ID</strong> into the field above. Cassette never needs the
              Client Secret.
            </li>
          </ol>
          <p className="caveat">
            <strong>The Spotify account that owns the app needs Premium</strong>, and so does the account
            you listen with. On Free, the player connects and then refuses to stream; that is Spotify's
            rule.
          </p>
        </details>

        <div className="row actions">
          {auth.phase === "authorizing" ? (
            <button className="key" onClick={onCancel}>
              Cancel sign-in
            </button>
          ) : (
            <button className="key primary" disabled={!valid} onClick={onConnect}>
              {auth.phase === "signed-out" || auth.phase === "error" ? "Connect Spotify" : "Reconnect"}
            </button>
          )}
          {auth.phase !== "unconfigured" && (
            <button className="key" onClick={() => setConfirming("disconnect")}>
              Disconnect
            </button>
          )}
        </div>

        {confirming === "disconnect" && (
          <div className="confirm" role="alertdialog" aria-label="Confirm disconnect">
            <p>
              Disconnecting removes the saved Spotify session from this computer and unregisters
              Cassette's player. Your Client ID stays. You can connect again at any time.
            </p>
            <div className="row">
              <button
                className="key primary"
                onClick={() => {
                  setConfirming(null);
                  onDisconnect();
                }}
              >
                Disconnect
              </button>
              <button className="key" onClick={() => setConfirming(null)}>
                Keep connected
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h2>This computer</h2>
        <p>
          The Spotify session is stored with Windows Data Protection, tied to your Windows account. The
          access token is kept in memory and renewed automatically.
        </p>
        <button className="text" onClick={() => setConfirming("reset")}>
          Forget this Client ID and session
        </button>
        {confirming === "reset" && (
          <div className="confirm" role="alertdialog" aria-label="Confirm reset">
            <p>
              This removes the Client ID and the saved session. Cassette returns to its setup screen.
            </p>
            <div className="row">
              <button
                className="key primary"
                onClick={() => {
                  setConfirming(null);
                  onReset();
                }}
              >
                Forget everything
              </button>
              <button className="key" onClick={() => setConfirming(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Keyboard</h2>
        <p>Space: play or pause. Ctrl + Left or Right: previous or next track.</p>
      </div>

      <div className="panel">
        <h2>About</h2>
        <p>
          Cassette is open source under the MIT licence. You bring your own Spotify Client ID, and
          Cassette ships no credentials. It is not affiliated with, endorsed by, or sponsored by Spotify.
        </p>
      </div>
    </section>
  );
}
