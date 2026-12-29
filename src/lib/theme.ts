/**
 * Which light the room is lit by.
 *
 * The palette already knows how to be dark: src/styles.css carries a full :root[data-theme="dark"]
 * block in which the interface tokens invert and the object does not, so the shelf stays wood and
 * the tape stays a lit object in a dark room. What was missing was anything that turned it on.
 *
 * Three choices, because there are three things a person can mean: follow the machine ("system"),
 * or overrule it ("light", "dark"). A person who wants dark wants it dark at noon, so an explicit
 * choice wins over the system setting and stays put until it is changed again.
 */

export type ThemeChoice = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

/** Follow the machine until someone says otherwise: a new install takes the room it is in. */
export const DEFAULT_THEME: ThemeChoice = "system";

export const THEME_CHOICES: ThemeChoice[] = ["system", "light", "dark"];

const STORAGE_KEY = "cassette.theme";

function safeStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function isChoice(value: unknown): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

export function readTheme(storage = safeStorage()): ThemeChoice {
  if (!storage) return DEFAULT_THEME;
  try {
    const saved = storage.getItem(STORAGE_KEY);
    return isChoice(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function writeTheme(choice: ThemeChoice, storage = safeStorage()): void {
  try {
    storage?.setItem(STORAGE_KEY, choice);
  } catch {
    // The choice still holds for this run if storage is blocked.
  }
}

/** What a choice means once the machine has had its say. */
export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): ResolvedTheme {
  if (choice === "system") return systemPrefersDark ? "dark" : "light";
  return choice;
}

/** The machine's own preference, and a way to hear about it changing mid-session. */
export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function watchSystemTheme(handler: (prefersDark: boolean) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const listener = (event: MediaQueryListEvent) => handler(event.matches);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * Put the resolved theme on the root, where the stylesheet reads it.
 *
 * The attribute is written for both themes rather than only for dark: a light theme is a choice
 * too, and a root that says "light" out loud is one a test or a screenshot can assert on.
 */
export function applyTheme(
  theme: ResolvedTheme,
  root: HTMLElement | undefined = typeof document === "undefined" ? undefined : document.documentElement,
): void {
  if (!root) return;
  root.dataset.theme = theme;
  // The window chrome and any OS-drawn edge take their cue from this, so it moves with the room.
  const meta = typeof document === "undefined" ? null : document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#14181b" : "#c5c9cc");
}
