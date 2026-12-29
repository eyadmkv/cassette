import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { probeResult, probeTarget } from "./lib/native";
import { applyTheme, readTheme, resolveTheme, systemPrefersDark } from "./lib/theme";

/**
 * The release workflow runs the packaged app with CASSETTE_EME_PROBE set and reads
 * the file this writes. It answers one question with no Spotify account needed:
 * can this WebView2 runtime reach a key system that Spotify's encrypted audio
 * needs? Without it, Cassette can register a device and still be silent.
 */
async function runProbe(): Promise<void> {
  const config = (robustness?: string): MediaKeySystemConfiguration[] => [
    {
      // "cenc" is the ISO Common Encryption init-data type for audio/mp4.
      // "cmaf" is a container name, not an init-data type: asking for it makes a
      // capable key system answer "unsupported", which is what the first probe did.
      initDataTypes: ["cenc"],
      audioCapabilities: [
        {
          contentType: 'audio/mp4; codecs="mp4a.40.2"',
          ...(robustness ? { robustness } : {}),
        },
      ],
    },
  ];

  const attempt = async (keySystem: string, robustness?: string): Promise<string> => {
    if (!("requestMediaKeySystemAccess" in navigator)) return "no EME in this webview";
    try {
      const access = await navigator.requestMediaKeySystemAccess(keySystem, config(robustness));
      return `available: ${access.keySystem}`;
    } catch (error) {
      return `unavailable: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  // Ask for the plainest configuration first. A key system that exists but
  // rejects a robustness level reports the same error as one that does not exist,
  // so both answers are needed to tell those two cases apart.
  // Windows takes the media panel, the lock screen and the media keys from the
  // media session, and the app shows its own name there instead of the track.
  // Whether WebView2 exposes the API at all decides which fault that is, so the
  // probe reports what it can do rather than what we hope it can.
  const mediaSession = (() => {
    const facts: Record<string, unknown> = {};
    const session = navigator.mediaSession;
    facts.present = Boolean(session);
    facts.hasMetadataConstructor = typeof MediaMetadata === "function";
    if (!session) return facts;
    try {
      if (typeof MediaMetadata === "function") {
        session.metadata = new MediaMetadata({
          title: "Probe title",
          artist: "Probe artist",
          album: "Probe album",
        });
        facts.titleReadBack = session.metadata?.title ?? null;
        facts.artistReadBack = session.metadata?.artist ?? null;
      }
      session.playbackState = "playing";
      facts.playbackState = session.playbackState;
      session.playbackState = "none";
    } catch (error) {
      facts.error = error instanceof Error ? error.message : String(error);
    }
    return facts;
  })();

  const payload = {
    userAgent: navigator.userAgent,
    mediaSession,
    widevine: {
      plain: await attempt("com.widevine.alpha"),
      secure: await attempt("com.widevine.alpha", "SW_SECURE_CRYPTO"),
    },
    playready: {
      plain: await attempt("com.microsoft.playready"),
      secure: await attempt("com.microsoft.playready", "SW_SECURE_CRYPTO"),
    },
    at: new Date().toISOString(),
  };
  await probeResult(JSON.stringify(payload, null, 2));
}

// The room is lit before the first paint, so a dark-mode launch does not flash white.
applyTheme(resolveTheme(readTheme(), systemPrefersDark()));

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
