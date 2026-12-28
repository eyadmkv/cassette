import { describe, expect, it } from "vitest";
import { DEFAULT_WINDOW_BEHAVIOUR, readWindowBehaviour, writeWindowBehaviour } from "./tray";

class MemoryStorage implements Storage {
  private held = new Map<string, string>();
  get length() {
    return this.held.size;
  }
  clear() {
    this.held.clear();
  }
  getItem(key: string) {
    return this.held.get(key) ?? null;
  }
  key(index: number) {
    return [...this.held.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.held.delete(key);
  }
  setItem(key: string, value: string) {
    this.held.set(key, String(value));
  }
}

describe("what closing the window does", () => {
  it("quits until someone says otherwise", () => {
    expect(readWindowBehaviour(new MemoryStorage())).toEqual(DEFAULT_WINDOW_BEHAVIOUR);
  });

  it("remembers keeping it in the tray", async () => {
    const storage = new MemoryStorage();
    await writeWindowBehaviour({ keepInTray: true, noticeSeen: true }, storage);
    expect(readWindowBehaviour(storage)).toEqual({ keepInTray: true, noticeSeen: true });
  });

  it("counts an unreadable entry as the default rather than as a choice", () => {
    const storage = new MemoryStorage();
    storage.setItem("cassette.windowBehaviour", "{not json");
    expect(readWindowBehaviour(storage)).toEqual(DEFAULT_WINDOW_BEHAVIOUR);
  });
});
