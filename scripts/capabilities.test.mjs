import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
const directory = join(root, "src-tauri/capabilities");
const capabilities = readdirSync(directory)
  .filter((name) => name.endsWith(".json"))
  .map((name) => ({ name, ...JSON.parse(readFileSync(join(directory, name), "utf8")) }));

/** Every window the app opens, by the label the shell and the pages both know it by. */
const windows = (config.app?.windows ?? []).map((window) => window.label);

/** A capability's window list is matched as globs, and a list that is not there covers all. */
function covers(capability, label) {
  const patterns = capability.windows ?? capability.webviews ?? [];
  if (patterns.length === 0) return true;
  return patterns.some((pattern) => {
    const source = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");
    return new RegExp(`^${source}$`).test(label);
  });
}

const covering = (label) => capabilities.filter((capability) => covers(capability, label));
const permissions = (label) => covering(label).flatMap((capability) => capability.permissions ?? []);

describe("the window permissions", () => {
  it("declares a capability for every window the app opens", () => {
    // A window no capability covers is not a window with no permissions, it is a window where
    // every command is refused. The pages are written to swallow a refusal, because a browser
    // has no bridge at all, so the failure is silent: the tray popup drew an empty deck for two
    // releases while the window behind it played, because the only capability named "main".
    const uncovered = windows.filter((label) => covering(label).length === 0);
    expect(uncovered).toEqual([]);
  });

  it("lets the tray popup speak the bridge it is built on", () => {
    // The popup listens for the state it draws and asks for a fresh one when it is opened. Both
    // are event commands, and neither is allowed without the event permission.
    expect(permissions("tray")).toContain("core:event:default");
  });

  it("does not hand the popup the permissions it has no use for", () => {
    // The popup is a strip with five keys on it: it never opens a dialog, installs an update or
    // restarts the app, so its capability is the event set and nothing else.
    expect(permissions("tray")).not.toContain("updater:default");
    expect(permissions("tray")).not.toContain("process:default");
    expect(permissions("tray")).not.toContain("dialog:default");
  });

  it("keeps the window that owns playback on the full set", () => {
    expect(permissions("main")).toContain("core:default");
    expect(permissions("main")).toContain("dialog:default");
  });
});
