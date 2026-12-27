import { describe, expect, it } from "vitest";
import {
  DEFAULT_CLOSE_TO_BACKGROUND_SETTINGS,
  readCloseToBackgroundSettings,
  writeCloseToBackgroundSettings,
} from "./close-to-background";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("close-to-background settings", () => {
  it("defaults to off", () => {
    expect(readCloseToBackgroundSettings(new MemoryStorage() as unknown as Storage)).toEqual(
      DEFAULT_CLOSE_TO_BACKGROUND_SETTINGS,
    );
  });

  it("persists the user's choice", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    writeCloseToBackgroundSettings({ enabled: true }, storage);
    expect(readCloseToBackgroundSettings(storage)).toEqual({ enabled: true });
  });

  it("treats malformed and non-true values as off", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    storage.setItem("cassette.closeToBackground", JSON.stringify({ enabled: "true" }));
    expect(readCloseToBackgroundSettings(storage)).toEqual({ enabled: false });
    storage.setItem("cassette.closeToBackground", "{");
    expect(readCloseToBackgroundSettings(storage)).toEqual({ enabled: false });
  });
});
