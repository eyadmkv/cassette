import { useState } from "react";
import { clientIdPattern, redirectUri } from "./lib/spotify/auth";
import { openExternal } from "./lib/native";

const DASHBOARD = "https://developer.spotify.com/dashboard";

export function Setup({
  clientId,
  message,
  onSave,
}: {
  clientId: string;
  message?: string;
  onSave: (value: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(clientId);
  const [local, setLocal] = useState("");
  const [saving, setSaving] = useState(false);
  const valid = clientIdPattern.test(value.trim());

  const save = async () => {
    setSaving(true);
    try {
      const ok = await onSave(value);
      if (!ok) setLocal("That does not look like a Client ID. It is 32 letters and numbers.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="page setup">
      <h1>Set up Cassette</h1>
      <p className="lede">
        Cassette is an open source Spotify player. It has no Spotify app of its own, so you bring your
        own Client ID: you create a free Spotify app in your developer dashboard and paste its Client
        ID here. Nothing secret is involved, and no credentials ship with Cassette.
      </p>

      <div className="panel">
        <h2>1. Create your Spotify app</h2>
        <ol>
          <li>
            Open the{" "}
            <button className="text" onClick={() => void openExternal(DASHBOARD)}>
              Spotify developer dashboard
            </button>{" "}
            and sign in. If you do not have a developer account yet, accept the terms when asked.
          </li>
          <li>
            Choose <strong>Create app</strong>. Name it anything you like, for example “Cassette”. For
            the website, <code>https://github.com/eyadmkv/cassette</code> is fine.
          </li>
          <li>
            Under <strong>Redirect URIs</strong>, paste exactly this, including the port and the path:
            <br />
            <code>{redirectUri()}</code>
          </li>
          <li>
            Tick <strong>Web API</strong> and save. Open the app and copy its <strong>Client ID</strong>.
            Leave the Client Secret alone; Cassette never uses it.
          </li>
        </ol>
      </div>

      <div className="panel">
        <h2>2. Paste the Client ID</h2>
        <label htmlFor="client">Client ID</label>
        <div className="row">
          <input
            id="client"
            value={value}
            spellCheck={false}
            autoComplete="off"
            aria-describedby="client-hint"
            aria-invalid={value.length > 0 && !valid}
            placeholder="32 letters and numbers"
            onChange={(event) => {
              setValue(event.target.value);
              setLocal("");
            }}
          />
          <button className="key primary" disabled={!valid || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        <p id="client-hint" role="status">
          {local || message || (value && !valid ? "A Client ID is 32 letters and numbers." : "")}
        </p>
        <p className="caveat">
          <strong>Your Spotify account needs Premium.</strong> The Web Playback SDK only streams for
          Premium accounts, and Spotify also requires Premium on the account that owns the developer
          app. On Free, Cassette will connect and then refuse to play, which is Spotify's rule, not a
          Cassette bug.
        </p>
      </div>

      <p className="fine">
        Cassette is not affiliated with, endorsed by, or sponsored by Spotify. You can remove its
        access at any time from your Spotify account page.
      </p>
    </section>
  );
}
