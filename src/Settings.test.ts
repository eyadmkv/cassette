import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Settings } from "./Settings";
import { DEFAULT_DISCORD_SETTINGS } from "./lib/discord-presence";
import { emptySnapshot } from "./lib/playback";
import { DEFAULT_SHELF_SETTINGS } from "./lib/shelf-settings";

it("offers no folder of your own music while the local library is off", () => {
  // A panel that is absent cannot be clicked and cannot be reported as broken. The feature's code
  // stays in the tree behind one flag, so this is about what Settings offers, not what exists.
  const markup = renderToStaticMarkup(
    createElement(Settings, {
      auth: { phase: "signed-out", clientId: "a".repeat(32) },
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
      theme: "system",
      onThemeChange: () => undefined,
    }),
  );
  expect(markup).not.toContain("Your own music");
  expect(markup).not.toContain("folder");
});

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
      theme: "system",
      onThemeChange: () => undefined,
    }),
  );

  expect(markup).toContain('role="alert"');
  expect(markup).toContain(message);
});

it("does not tell the user the player has not been chosen", () => {
  // There is one player and it is Spotify's; a signed-out Settings screen used to say an engine had
  // not been chosen yet, which reads as a decision waiting on the user.
  const markup = renderToStaticMarkup(
    createElement(Settings, {
      auth: { phase: "signed-out", clientId: "a".repeat(32) },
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
      theme: "system",
      onThemeChange: () => undefined,
      discord: DEFAULT_DISCORD_SETTINGS,
      onDiscordChange: () => undefined,
      resume: true,
      onResumeChange: () => undefined,
    }),
  );
  expect(markup).not.toContain("has not chosen a playback engine");
  expect(markup).toContain("Plays through Spotify&#x27;s own player once you are connected.");
});
