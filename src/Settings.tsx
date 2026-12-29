import { useEffect, useState } from "react";
import { LocalFolder } from "./LocalFolder";
import { localLibraryEnabled } from "./lib/local/feature";
import type { AuthState } from "./lib/session";
import type { PlaybackSnapshot } from "./lib/playback";
import type { UpdateState } from "./lib/update";
import { clientIdPattern, redirectUri } from "./lib/spotify/auth";
import { transportShortcutSentence } from "./lib/shortcuts";
import {
  chooseSoloistExecutable,
  openExternal,
  soloistBuildInfo,
  soloistExecutablePathSet,
  soloistInstall,
  soloistIsConfigured,
  soloistKeyClear,
  soloistKeySet,
  soloistManualKeyInfo,
  soloistUseExistingKey,
  type ManualKeyInfo,
  soloistResolveExecutable,
  type RecordedBuild,
} from "./lib/native";
import type { ShelfSettings } from "./lib/shelf-settings";
import { readWindowBehaviour, writeWindowBehaviour } from "./lib/tray";
import type { DiscordSettings } from "./lib/discord-presence";
import { THEME_CHOICES, type ThemeChoice } from "./lib/theme";

const DASHBOARD = "https://developer.spotify.com/dashboard";

export function Settings({
  auth,
  snapshot,
  onSaveClientId,
  onConnect,
  onCancel,
  onDisconnect,
  onReset,
  update,
  onCheckUpdate,
  onInstallUpdate,
  onRestart,
  shelfSettings,
  onShelfSettingsChange,
  theme,
  onThemeChange,
  discord,
  onDiscordChange,
  resume,
  onResumeChange,
}: {
  auth: AuthState;
  snapshot: PlaybackSnapshot;
  onSaveClientId: (value: string) => Promise<boolean>;
  onConnect: () => void;
  onCancel: () => void;
  onDisconnect: () => void;
  onReset: () => void;
  update: UpdateState;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
  onRestart: () => void;
  shelfSettings: ShelfSettings;
  onShelfSettingsChange: (settings: ShelfSettings) => void;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
  discord: DiscordSettings;
  onDiscordChange: (settings: DiscordSettings) => void;
  resume: boolean;
  onResumeChange: (on: boolean) => void;
}) {
  const [id, setId] = useState(auth.clientId);
  const [windowBehaviour, setWindowBehaviour] = useState(() => readWindowBehaviour());
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState<"disconnect" | "reset" | null>(null);
  const valid = clientIdPattern.test(id.trim());
  const changed = id.trim() !== auth.clientId;

  const save = async () => {
    const ok = await onSaveClientId(id);
    setNote(ok ? "Saved. Connect when you are ready." : "That is not a valid Client ID.");
  };

  const [soloistKey, setSoloistKey] = useState("");
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [keyNote, setKeyNote] = useState("");
  const [soloistPath, setSoloistPath] = useState("");
  const [soloistNote, setSoloistNote] = useState("");
  const [manualKey, setManualKey] = useState<ManualKeyInfo | null>(null);
  const [build, setBuild] = useState<RecordedBuild | null>(null);

  const describe = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

  const refreshSoloist = async () => {
    const resolved = await soloistResolveExecutable().catch(() => "");
    setSoloistPath(resolved);
    setBuild(await soloistBuildInfo().catch(() => null));
  };

  useEffect(() => {
    void refreshSoloist();
    void soloistIsConfigured()
      .then(setKeyConfigured)
      .catch(() => setKeyConfigured(null));
  }, []);

  const saveKey = async () => {
    const value = soloistKey.trim();
    if (!value) return;
    try {
      await soloistKeySet(value);
      setSoloistKey("");
      setKeyConfigured(true);
      setManualKey(null);
      setKeyNote("Saved. Soloist is not in use, so this key is not used to play your music.");
      await refreshSoloist();
    } catch (error) {
      // A save that cannot complete is not a dead end: the person can set the
      // key with Spotify's own command and tell Cassette to use it.
      setKeyNote(describe(error));
      await showManualKeyPath();
    }
  };

  const showManualKeyPath = async () => {
    try {
      setManualKey(await soloistManualKeyInfo());
    } catch {
      setManualKey(null);
    }
  };

  const adoptExistingKey = async () => {
    try {
      await soloistUseExistingKey(true);
      setKeyNote("Cassette will not write over the key in Soloist's data folder. Soloist is not in use.");
      await refreshSoloist();
      await showManualKeyPath();
    } catch (error) {
      setKeyNote(describe(error));
    }
  };

  const copyCommand = async () => {
    if (!manualKey) return;
    try {
      await navigator.clipboard.writeText(manualKey.command);
      setKeyNote("Command copied.");
    } catch {
      setKeyNote("Could not copy. Select the command and copy it yourself.");
    }
  };

  const clearKey = async () => {
    try {
      await soloistKeyClear();
      setKeyConfigured(false);
      setKeyNote("Key removed.");
      await refreshSoloist();
    } catch (error) {
      setKeyNote(describe(error));
    }
  };

  const applySoloistPath = async (value: string | null) => {
    try {
      await soloistExecutablePathSet(value);
      setSoloistNote(
        value
          ? "Saved this copy of Soloist. It is not in use."
          : "Back to the build Cassette downloaded.",
      );
      await refreshSoloist();
    } catch (error) {
      setSoloistNote(describe(error));
    }
  };

  const downloadSoloist = async () => {
    setSoloistNote("Downloading Spotify Soloist…");
    try {
      await soloistInstall();
      setSoloistNote("Soloist is installed. It is not in use.");
      await refreshSoloist();
    } catch (error) {
      setSoloistNote(describe(error));
    }
  };

  const chooseSoloist = async () => {
    const picked = await chooseSoloistExecutable().catch((error) => {
      setSoloistNote(describe(error));
      return null;
    });
    if (picked) await applySoloistPath(picked);
  };

  const engineLine = (() => {
    if (auth.engine === "sdk") {
      const reason = auth.engineReason ? ` ${auth.engineReason}` : "";
      return `Playing through Spotify's SDK player.${reason}`.trim();
    }
    // One engine, and it is not chosen here: Cassette plays through Spotify's own player. Before
    // the session has reported one, the honest line is that it has not started yet - saying that
    // nothing has been chosen reads as a decision still to make, which is not true.
    return "Plays through Spotify's own player once you are connected.";
  })();

  const buildLine = build?.buildDate
    ? `Installed build ${build.version ?? ""} built ${build.buildDate}`.trim()
    : "";

  /**
   * What the engine is doing right now, in one line, at the top of Settings.
   *
   * The build line below reports what is installed, which is not the same
   * thing: an engine can be installed and started and still not be playing,
   * and that state used to be invisible here.
   */
  const engineState = (() => {
    if (snapshot.connection === "ready") {
      return "Spotify's own player is running and connected.";
    }
    if (snapshot.connection === "connecting") {
      return "Starting Spotify's player…";
    }
    if (snapshot.connection === "error") {
      return `The player stopped: ${snapshot.message ?? "no reason given."}`;
    }
    if (snapshot.connection === "signed-out") {
      return "Not connected to Spotify. Sign in to play.";
    }
    return "Cassette has not started a player yet.";
  })();

  const status = snapshot.message ?? (() => {
    switch (snapshot.connection) {
      case "ready":
        return "Connected. Cassette's playback engine is ready.";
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
        <h2>Appearance</h2>
        <fieldset className="shelf-setting">
          <legend>Theme</legend>
          <p className="fine">
            Dark keeps the shelf wood and the tape lit, the way a room looks at night. Following the
            system changes with Windows; choosing one keeps it until you change it.
          </p>
          <div className="setting-options">
            {THEME_CHOICES.map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={theme === value}
                  onChange={() => onThemeChange(value)}
                />
                {value === "system" ? "Follow the system" : value[0].toUpperCase() + value.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="panel engine-state">
        <h2>Playback</h2>
        <p role="status">{engineState}</p>
        <p className="fine">{engineLine}</p>
      </div>

      <div className="panel">
        <h2>On launch</h2>
        <fieldset className="shelf-setting">
          <legend>Pick up where I left off</legend>
          <p className="fine">
            The last page, the tape that was on the deck, and how far into it you were. Nothing plays
            until you press play.
          </p>
          <div className="setting-options">
            <label>
              <input type="radio" name="resume" checked={resume} onChange={() => onResumeChange(true)} />
              On
            </label>
            <label>
              <input type="radio" name="resume" checked={!resume} onChange={() => onResumeChange(false)} />
              Off
            </label>
          </div>
        </fieldset>
      </div>

      <div className="panel">
        <h2>When I close the window</h2>
        <fieldset className="shelf-setting">
          <legend>Closing Cassette</legend>
          <p className="fine">
            Quitting stops the music. Keeping it in the tray leaves Cassette running with its icon
            beside the clock, and the window comes back when you click it.
          </p>
          <div className="setting-options">
            <label>
              <input
                type="radio"
                name="close-behaviour"
                checked={!windowBehaviour.keepInTray}
                onChange={() => {
                  const next = { ...windowBehaviour, keepInTray: false };
                  setWindowBehaviour(next);
                  void writeWindowBehaviour(next);
                }}
              />
              Quit Cassette
            </label>
            <label>
              <input
                type="radio"
                name="close-behaviour"
                checked={windowBehaviour.keepInTray}
                onChange={() => {
                  const next = { ...windowBehaviour, keepInTray: true };
                  setWindowBehaviour(next);
                  void writeWindowBehaviour(next);
                }}
              />
              Keep playing in the tray
            </label>
          </div>
        </fieldset>
      </div>

      <div className="panel shelf-settings">
        <h2>Shelf</h2>
        <p>Choose how the saved-album shelf looks, sorts, and responds to a pull.</p>

        <fieldset className="shelf-setting">
          <legend>Colour intensity</legend>
          <p className="fine">How strongly each tape label takes colour from its cover.</p>
          <div className="setting-options">
            {(["low", "medium", "high"] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="label-intensity"
                  value={value}
                  checked={shelfSettings.labelIntensity === value}
                  onChange={() => onShelfSettingsChange({ ...shelfSettings, labelIntensity: value })}
                />
                {value[0].toUpperCase() + value.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="shelf-setting">
          <legend>Shelf order</legend>
          <div className="setting-options">
            <label>
              <input
                type="radio"
                name="shelf-order"
                value="recently-played"
                checked={shelfSettings.shelfOrder === "recently-played"}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, shelfOrder: "recently-played" })}
              />
              Recently played
            </label>
            <label>
              <input
                type="radio"
                name="shelf-order"
                value="artist-a-z"
                checked={shelfSettings.shelfOrder === "artist-a-z"}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, shelfOrder: "artist-a-z" })}
              />
              Artist A to Z
            </label>
            <label>
              <input
                type="radio"
                name="shelf-order"
                value="added"
                checked={shelfSettings.shelfOrder === "added"}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, shelfOrder: "added" })}
              />
              Added
            </label>
          </div>
        </fieldset>

        <fieldset className="shelf-setting">
          <legend>Play on pull</legend>
          <div className="setting-options">
            <label>
              <input
                type="radio"
                name="play-on-pull"
                checked={shelfSettings.playOnPull}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, playOnPull: true })}
              />
              On
            </label>
            <label>
              <input
                type="radio"
                name="play-on-pull"
                checked={!shelfSettings.playOnPull}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, playOnPull: false })}
              />
              Pull-then-press
            </label>
          </div>
        </fieldset>

        <fieldset className="shelf-setting">
          <legend>Remember shelf position</legend>
          <div className="setting-options">
            <label>
              <input
                type="radio"
                name="remember-position"
                checked={shelfSettings.rememberPosition}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, rememberPosition: true })}
              />
              On
            </label>
            <label>
              <input
                type="radio"
                name="remember-position"
                checked={!shelfSettings.rememberPosition}
                onChange={() => onShelfSettingsChange({ ...shelfSettings, rememberPosition: false })}
              />
              Off
            </label>
          </div>
        </fieldset>
      </div>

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
            aria-invalid={id.length > 0 && !valid}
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
            Spotify's personal app access tier requires the developer app owner to have Premium.
            Any playback-account requirements are reported when you connect.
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

        {auth.phase === "error" && auth.message && <p role="alert">{auth.message}</p>}

        {confirming === "disconnect" && (
          <div
            className="confirm"
            role="alertdialog"
            aria-label="Confirm disconnect"
            aria-describedby="disconnect-description"
          >
            <p id="disconnect-description">
              Disconnecting removes the saved Spotify session from this computer and stops Cassette's active playback engine. Your Client ID stays. You can connect again at any time.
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
          <div
            className="confirm"
            role="alertdialog"
            aria-label="Confirm reset"
            aria-describedby="reset-description"
          >
            <p id="reset-description">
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

      {/* The folder panel is not offered at all while the feature is off: an absent control is
          not a bug report, a greyed-out one is. */}
      {localLibraryEnabled() ? <LocalFolder /> : null}

      <div className="panel">
        <h2>Updates</h2>
        {update.phase === "idle" && (
          <p>Cassette checks for a new version when it starts and every few hours after that.</p>
        )}
        {update.phase === "checking" && <p role="status">Looking for a new version…</p>}
        {update.phase === "current" && (
          <p role="status">
            This is the newest version{update.version ? ` (${update.version})` : ""}.
          </p>
        )}
        {update.phase === "available" && (
          <div className="update">
            <p role="status">
              Version {update.version} is available. Nothing is downloaded until you ask.
            </p>
            {update.notes && <p className="caveat">{update.notes}</p>}
            <button className="key primary" onClick={onInstallUpdate}>
              Download and install {update.version}
            </button>
          </div>
        )}
        {update.phase === "downloading" && (
          <p role="status">
            Downloading version {update.version}
            {typeof update.progress === "number" ? `, ${update.progress}%` : ""}…
          </p>
        )}
        {update.phase === "ready" && (
          <div className="update">
            <p role="status">
              Version {update.version} is installed. Restart Cassette to use it. Restarting stops the
              music that is playing now, so choose when.
            </p>
            <button className="key primary" onClick={onRestart}>
              Restart Cassette
            </button>
          </div>
        )}
        {update.phase === "error" && <p role="alert">{update.message ?? "The update did not work."}</p>}
        {update.phase !== "downloading" && (
          <button className="text" onClick={onCheckUpdate} disabled={update.phase === "checking"}>
            Check for updates now
          </button>
        )}
      </div>

      <div className="panel">
        <h2>Soloist</h2>
        <p>
          Not in use. Cassette plays through Spotify's SDK player, and you do not need Soloist or a
          Soloist key.
          {keyConfigured && " A Soloist key is still saved on this computer. You can remove it below."}
        </p>

        <details>
          <summary>Soloist key and program</summary>

          <label htmlFor="soloist-key">Soloist API key</label>
          <div className="row">
            <input
              id="soloist-key"
              type="password"
              value={soloistKey}
              spellCheck={false}
              autoComplete="off"
              placeholder={keyConfigured ? "A key is saved" : "Paste your Soloist API key"}
              onChange={(event) => {
                setSoloistKey(event.target.value);
                setKeyNote("");
              }}
            />
            <button className="key" disabled={!soloistKey.trim()} onClick={() => void saveKey()}>
              Save
            </button>
          </div>
          {keyConfigured && (
            <>
              <button className="text" onClick={() => void clearKey()}>
                Remove the saved key
              </button>
              <p className="hint">
                Removing the key also signs Soloist out on this machine and clears its
                downloaded data folder, so nothing of the credential is left behind.
              </p>
            </>
          )}
          <p role="status">
            {keyNote ||
              (keyConfigured === false
                ? "No Soloist key is saved."
                : "")}
          </p>

          {manualKey && (
            <div className="panel manual-key">
              <h2>Set the key by hand</h2>
              <p>
                Cassette could not write the key itself. Spotify's own command does the same job, though
                Soloist is not in use either way. To set the key, run this in Command Prompt or
                PowerShell, paste your key when it asks, and press Enter:
              </p>
              <div className="row soloist-actions">
                <button className="key soloist-download" onClick={() => void copyCommand()}>
                  Copy the command
                </button>
                <code className="text">{manualKey.command}</code>
              </div>
              <p>
                The key is stored in <code>{manualKey.dataDir}</code>, so you can check that it
                arrived.
              </p>
              <button className="key" onClick={() => void adoptExistingKey()}>
                Keep the key I set up myself
              </button>
              <p>
                {manualKey.manual
                  ? "Cassette is already set to keep that key and will not write one over it."
                  : "Until you press that, Cassette keeps trying to write the key itself."}
              </p>
            </div>
          )}

          <label htmlFor="soloist-path">Soloist executable</label>
          <div className="row">
            <input
              id="soloist-path"
              value={soloistPath}
              readOnly
              spellCheck={false}
              placeholder="No Soloist installed yet"
            />
            <button className="key" onClick={() => void chooseSoloist()}>
              Choose
            </button>
          </div>
          <div className="row soloist-actions">
            <button className="key soloist-download" onClick={() => void downloadSoloist()}>
              Download Soloist
            </button>
            <button className="text" onClick={() => void applySoloistPath(null)}>
              Use the build Cassette downloaded
            </button>
          </div>
          <p role="status">{soloistNote || buildLine}</p>
        </details>
      </div>

      <div className="panel">
        <h2>Discord</h2>
        <p>
          Shows what you are playing in your Discord profile: the track, the artist, the album cover
          and a progress bar. Off unless you turn it on, and nothing is shown while Cassette is
          paused.
        </p>
        <label className="discord-toggle">
          <input
            type="checkbox"
            checked={discord.enabled}
            onChange={() => onDiscordChange({ ...discord, enabled: !discord.enabled })}
          />
          Show what I am playing in Discord
        </label>
      </div>

      <div className="panel">
        <h2>Keyboard</h2>
        <p>
          {transportShortcutSentence()} None of them applies while a button, a field or a tape has
          focus.
        </p>
        <p>
          On the shelf: arrow keys move between tapes and planks, Home and End go to the first and last
          loaded tape, and Page Up and Page Down jump a screen. Enter or Space pulls a tape; press again
          to send it to the deck. Escape puts it back.
        </p>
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
