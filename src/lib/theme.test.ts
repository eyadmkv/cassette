import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCENT_MIN_CONTRAST, contrast, DECK_STRIP, DEFAULT_PALETTE, hexToRgb, LABEL_PAPER } from "./palette";
import { parsePreference, THEME_KEY } from "./theme";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const styles = read("src/styles.css");

const blocks = [...styles.matchAll(/^:root(\[data-theme="dark"\])? \{([^}]*)\}/gm)];
const tokensIn = (body: string) =>
  Object.fromEntries([...body.matchAll(/--([\w-]+): ([^;]+);/g)].map(([, name, value]) => [name, value]));
const constant = tokensIn(blocks[0][2]);
const light = tokensIn(blocks[1][2]);
const dark = tokensIn(blocks[2][2]);
const themes = { light: { ...constant, ...light }, dark: { ...constant, ...dark } };
const six = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex);
const channels = (value: string): [number, number, number] => value.startsWith("#")
  ? hexToRgb(six(value)).map((channel) => channel / 255) as [number, number, number]
  : value.split(/\s+/).map((channel) => Number(channel) / 255) as [number, number, number];
const composite = (front: [number, number, number], back: [number, number, number], opacity: number): [number, number, number] =>
  front.map((channel, index) => channel * opacity + back[index] * (1 - opacity)) as [number, number, number];
const hex = (value: [number, number, number]) => `#${value.map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;

describe("theme tokens", () => {
  it("gives every themed token a light and a dark value", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    expect(Object.keys(light).length).toBeGreaterThan(40);
  });

  it("keeps literal colours out of the rules", () => {
    const rules = blocks.reduce((css, [block]) => css.replace(block, ""), styles);
    for (const css of [rules, ...["deck", "shelf", "explore", "lyrics"].map((name) => read(`src/${name}.css`))]) {
      const plain = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("data:.*?"\)/g, "");
      expect(plain.match(/#[\da-f]{3,8}\b|rgba?\(\s*\d|:\s*(white|black)\b/gi)).toBeNull();
    }
  });

  it("only uses tokens that exist", () => {
    const painted = ["ink", "fill", "timeline-fill", "wood", "far", "depth", "tilt", "near", "case-top", "tape-height", "alphabet-dock-top",
      "color-accent-deep", "color-accent-ondark", "motion-fast", "motion-standard", "lyrics-paper", "lyrics-quiet", "lyrics-gutter", "lyrics-accent", "word-progress"];
    const all = ["styles", "deck", "shelf", "explore", "lyrics"].map((name) => read(`src/${name}.css`)).join("");
    const used = new Set([...all.matchAll(/var\(--([\w-]+)/g)].map(([, name]) => name));
    expect([...used].filter((name) => !(name in themes.light) && !painted.includes(name))).toEqual([]);
  });
});

describe("recessed album sides", () => {
  const rule = /\.album-side-group\.is-recessed\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
  const opacity = Number(/opacity:\s*([.\d]+)/.exec(rule)?.[1]);
  const washOpacity = Number(/rgb\(var\(--wash\)\s*\/\s*([.\d]+)\)/.exec(rule)?.[1]);

  it.each(["light", "dark"] as const)("keeps both title and supporting text at 4.8:1 in %s", (theme) => {
    const parent = channels(themes[theme]["color-canvas"]);
    const wash = channels(themes[theme].wash);
    const grounds = [parent, channels(themes[theme]["canvas-near"]), channels(themes[theme]["canvas-sheen"]), channels(themes[theme]["canvas-far"])];
    for (const base of grounds) {
      const background = composite(composite(wash, base, washOpacity), base, opacity);
      const ink = composite(channels(themes[theme]["color-ink"]), base, opacity);
      const secondary = composite(channels(themes[theme]["color-text-secondary"]), base, opacity);
      expect(contrast(hex(ink), hex(background))).toBeGreaterThanOrEqual(4.8);
      expect(contrast(hex(secondary), hex(background))).toBeGreaterThanOrEqual(4.8);
    }
    expect(themes[theme]["color-label"]).toBe(LABEL_PAPER[theme]);
  });

  it("uses the secondary text token for placeholders at full opacity", () => {
    expect(styles).toMatch(/::placeholder\s*\{\s*color:\s*var\(--color-text-secondary\);\s*opacity:\s*1;/);
  });
});

describe.each(["light", "dark"] as const)("%s contrast", (theme) => {
  const token = (name: string) => six(themes[theme][name]);

  it.each([
    ["color-ink", "color-canvas"], ["color-ink", "color-surface"], ["color-ink", "color-border"],
    ["color-text-secondary", "color-canvas"], ["color-text-secondary", "color-surface"],
    ["color-text-secondary", "canvas-near"], ["color-text-secondary", "canvas-sheen"],
    ["color-text-secondary", "key-top"], ["color-text-secondary", "key-face"],
    ["color-ink", "key-top"], ["color-ink", "key-face"], ["color-ink", "deck-key-top"], ["color-ink", "deck-key-foot"],
    ["color-on-ink", "color-ink"], ["color-ink", "alert-wash"], ["color-accent-text", "color-surface"],
    ["on-accent", "color-accent"], ["on-accent", "color-accent-hover"],
    ["paper-ink", "paper"], ["paper-ink-secondary", "paper"], ["paper-ink", "color-label"], ["paper-ink-secondary", "color-label"], ["case-ink", "case"], ["readout-ink", "readout"],
  ])("reads %s on %s", (ink, ground) => {
    expect(contrast(token(ink), token(ground))).toBeGreaterThanOrEqual(4.5);
  });

  it("shows the focus ring on the key tray", () => {
    expect(contrast(token("case-ink"), token("tray-top"))).toBeGreaterThanOrEqual(3);
    expect(contrast(token("case-ink"), token("tray-face"))).toBeGreaterThanOrEqual(3);
  });

  it("keeps the accent visible on panels, paper and the deck strip", () => {
    expect(contrast(token("color-accent"), token("color-surface"))).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
    expect(contrast(token("color-accent"), token("color-label"))).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
    expect(token("paper")).toBe(LABEL_PAPER[theme]);
    expect(contrast(DEFAULT_PALETTE.accent, LABEL_PAPER[theme])).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
    expect(contrast(DEFAULT_PALETTE.onDark, DECK_STRIP[theme])).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
  });
});

describe("before first paint", () => {
  const script = read("public/theme-init.js");
  const page = read("index.html");
  const tauri = JSON.parse(read("src-tauri/tauri.conf.json")) as { app: { security: { csp: string } } };
  const boot = (saved: string | null, osDark: boolean) => {
    const root = { dataset: {} as Record<string, string> };
    new Function("localStorage", "matchMedia", "document", script)(
      { getItem: (key: string) => (key === THEME_KEY ? saved : null) },
      () => ({ matches: osDark }),
      { documentElement: root },
    );
    return root.dataset.theme;
  };

  it("loads synchronously from a same-origin script allowed by Tauri's CSP", () => {
    const scriptAt = page.indexOf('<script src="/theme-init.js"></script>');
    expect(scriptAt).toBeGreaterThanOrEqual(0);
    expect(scriptAt).toBeLessThan(page.indexOf("</head>"));
    const scriptSource = /script-src ([^;]+)/.exec(tauri.app.security.csp)?.[1] ?? "";
    expect(scriptSource).toContain("'self'");
    expect(scriptSource).not.toContain("'unsafe-inline'");
  });

  it("resolves like theme.ts", () => {
    for (const saved of [null, "system", "light", "dark", "nonsense"]) {
      for (const osDark of [true, false]) {
        const preference = parsePreference(saved);
        expect(boot(saved, osDark)).toBe(preference === "system" ? (osDark ? "dark" : "light") : preference);
      }
    }
  });
});
