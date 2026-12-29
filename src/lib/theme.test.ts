import { describe, expect, it } from "vitest";
import {
  applyTheme,
  DEFAULT_THEME,
  readTheme,
  resolveTheme,
  THEME_CHOICES,
  writeTheme,
  type ThemeChoice,
} from "./theme";

function fakeStorage(seed: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(seed));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, value),
  } as Storage;
}

describe("the theme choice", () => {
  it("follows the machine until someone says otherwise", () => {
    expect(DEFAULT_THEME).toBe("system");
    expect(readTheme(fakeStorage())).toBe("system");
  });

  it("remembers an explicit choice across launches", () => {
    const storage = fakeStorage();
    writeTheme("dark", storage);
    expect(readTheme(storage)).toBe("dark");
    writeTheme("light", storage);
    expect(readTheme(storage)).toBe("light");
  });

  it("treats a junk value as no choice rather than as dark", () => {
    expect(readTheme(fakeStorage({ "cassette.theme": "midnight" }))).toBe("system");
    expect(readTheme(fakeStorage({ "cassette.theme": "" }))).toBe("system");
  });

  it("survives storage being blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(readTheme(blocked)).toBe("system");
    expect(() => writeTheme("dark", blocked)).not.toThrow();
  });

  it("offers exactly three answers", () => {
    expect(THEME_CHOICES).toEqual(["system", "light", "dark"]);
  });
});

describe("resolving a choice against the machine", () => {
  it("follows the system setting when the choice is system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("keeps an explicit choice whatever the machine says", () => {
    // A person who wants dark wants it dark at noon.
    const explicit: ThemeChoice[] = ["dark", "light"];
    for (const choice of explicit) {
      expect(resolveTheme(choice, true)).toBe(choice);
      expect(resolveTheme(choice, false)).toBe(choice);
    }
  });
});

describe("putting the theme on the root", () => {
  const root = () => ({ dataset: {} as DOMStringMap }) as unknown as HTMLElement;

  it("names the theme for both light and dark, so neither is an absence", () => {
    const dark = root();
    applyTheme("dark", dark);
    expect(dark.dataset.theme).toBe("dark");
    const light = root();
    applyTheme("light", light);
    expect(light.dataset.theme).toBe("light");
  });

  it("does nothing when there is no root to write to", () => {
    expect(() => applyTheme("dark", undefined)).not.toThrow();
  });
});
