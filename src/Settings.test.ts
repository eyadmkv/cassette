import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Settings } from "./Settings";
import { DEFAULT_DISCORD_SETTINGS } from "./lib/discord-presence";
import { emptySnapshot } from "./lib/playback";
import { DEFAULT_SHELF_SETTINGS } from "./lib/shelf-settings";

it("shows Spotify sign-in errors in Settings", () => {
  const message = "You did not grant Cassette access to Spotify. Connect again when you are ready.";
  const markup = renderToStaticMarkup(
    createElement(Settings, {
      auth: { phase: "error", message, clientId: "a".repeat(32) },
      snapshot: { ...emptySnapshot, connection: "signed-out" },
      onSaveClientId: async () => true,
      onConnect: () => undefined,
      onCancel: () => undefined,
      onDisconnect: () => undefined,
      onReset: () => undefined,
      update: { phase: "idle" },
      onCheckUpdate: () => undefined,
      onInstallUpdate: () => undefined,
      onRestart: () => undefined,
      shelfSettings: DEFAULT_SHELF_SETTINGS,
      onShelfSettingsChange: () => undefined,
      discord: DEFAULT_DISCORD_SETTINGS,
      onDiscordChange: () => undefined,
      resume: true,
      onResumeChange: () => undefined,
    }),
  );

  expect(markup).toContain('role="alert"');
  expect(markup).toContain(message);
});
