import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { probeResult, probeTarget } from "./lib/native";

/**
 * The release workflow runs the packaged app with CASSETTE_EME_PROBE set and reads
 * the file this writes. It answers one question with no Spotify account needed:
 * can this WebView2 runtime reach a key system that Spotify's encrypted audio
 * needs? Without it, Cassette can register a device and still be silent.
 */
async function runProbe(): Promise<void> {
  const attempt = async (keySystem: string): Promise<string> => {
    if (!("requestMediaKeySystemAccess" in navigator)) return "no EME in this webview";
    try {
      const access = await navigator.requestMediaKeySystemAccess(keySystem, [
        {
          initDataTypes: ["cmaf"],
          audioCapabilities: [
            { contentType: 'audio/mp4; codecs="mp4a.40.2"', robustness: "SW_SECURE_CRYPTO" },
          ],
        },
      ]);
      return `available: ${access.keySystem}`;
    } catch (error) {
      return `unavailable: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const payload = {
    userAgent: navigator.userAgent,
    widevine: await attempt("com.widevine.alpha"),
    playready: await attempt("com.microsoft.playready"),
    at: new Date().toISOString(),
  };
  await probeResult(JSON.stringify(payload, null, 2));
}

const root = ReactDOM.createRoot(document.getElementById("root")!);

void (async () => {
  const target = await probeTarget().catch(() => null);
  if (target) {
    await runProbe().catch(async (error: unknown) => {
      await probeResult(
        JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      ).catch(() => undefined);
    });
    return;
  }
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
})();
