/** Which theme is showing. index.html decides it before first paint; this owns every change after that. */
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = "system" | Theme;

export const THEME_KEY = "cassette.theme";

const osDark = typeof matchMedia === "undefined" ? null : matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

export function parsePreference(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(THEME_KEY));
  } catch {
    return "system";
  }
}

let preference = readPreference();

export function currentTheme(): Theme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function apply() {
  const dark = preference === "dark" || (preference === "system" && osDark?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  listeners.forEach((listener) => listener());
}

osDark?.addEventListener("change", apply);
// Same answer as index.html. It only matters if that script was blocked: a flash, not a lost setting.
if (typeof document !== "undefined") apply();

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // The choice still holds for this run if browser storage is unavailable.
  }
  apply();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useTheme(): { preference: ThemePreference; theme: Theme } {
  return {
    preference: useSyncExternalStore(subscribe, () => preference),
    theme: useSyncExternalStore(subscribe, currentTheme),
  };
}
