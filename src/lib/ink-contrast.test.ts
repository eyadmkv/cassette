/**
 * Ink and the face it is written on, measured in both rooms.
 *
 * The active tab read as dark ink on the pressed tab's dark face for a whole release: the ink
 * token followed the room and the face did not, and nothing caught it because no test ever put a
 * colour next to the background it is painted on. This one does, twice:
 *
 *  - every tab face is measured against the ink that face is written in, at the floor words need;
 *  - every rule in the stylesheets that sets a colour and the background it sits on is measured in
 *    both rooms, at the floor where words stop being visible at all. That is the sweep: the tab was
 *    the bug he found, and the J-card in a dark room was the same bug in a second place.
 *
 * Colours that cannot be resolved from the stylesheet alone are skipped rather than guessed: a
 * translucent background sits on an ancestor this file cannot see, and the palette tokens are
 * written at runtime by the deck. The count of measured pairs is asserted so a resolver that
 * quietly stops resolving cannot leave the test passing over nothing.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast } from "./palette";

const dir = new URL("../", import.meta.url);
const sheets = readdirSync(dir)
  .filter((name) => name.endsWith(".css"))
  .map((name) => ({ name, text: readFileSync(new URL(name, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

type Decl = [string, string];
type Rule = { sheet: string; selector: string; decls: Decl[] };

const rules: Rule[] = [];
for (const sheet of sheets) {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sheet.text))) {
    const selector = match[1]!.trim().replace(/\s+/g, " ");
    if (!selector || selector.startsWith("@")) continue;
    const decls: Decl[] = [];
    for (const part of match[2]!.split(";")) {
      const colon = part.indexOf(":");
      if (colon < 0) continue;
      decls.push([part.slice(0, colon).trim(), part.slice(colon + 1).trim()]);
    }
    if (decls.length) rules.push({ sheet: sheet.name, selector, decls });
  }
}

/** The tokens each room paints with: light from :root, dark from :root plus its own overrides. */
function tokens(selector: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const rule of rules) {
    if (rule.selector !== selector) continue;
    for (const [name, value] of rule.decls) if (name.startsWith("--")) found.set(name, value);
  }
  return found;
}
const light = tokens(":root");
const dark = new Map([...light, ...tokens(':root[data-theme="dark"]')]);
const rooms = [
  { name: "light", vars: light },
  { name: "dark", vars: dark },
];

/** Follow var() through the room's tokens. A name nothing defines is not guessed at. */
function resolve(value: string, vars: Map<string, string>, depth = 0): string | null {
  if (depth > 12) return null;
  let missing = false;
  const out = value.replace(
    /var\(\s*(--[a-z0-9-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/gi,
    (_whole, name: string, fallback?: string) => {
      if (vars.has(name)) {
        const resolved = resolve(vars.get(name)!, vars, depth + 1);
        if (resolved === null) missing = true;
        return resolved ?? name;
      }
      if (fallback !== undefined) {
        const resolved = resolve(fallback.trim(), vars, depth + 1);
        if (resolved === null) missing = true;
        return resolved ?? fallback;
      }
      missing = true;
      return name;
    },
  );
  if (missing) return null;
  if (/var\(/i.test(out)) return null;
  return out;
}

type Ink = { hex: string; alpha: number };

/** The colours a value paints. color-mix() blends at render time, so its stops are not one. */
function inks(value: string): Ink[] {
  const text = value.replace(/color-mix\([^()]*(?:\([^()]*\)[^()]*)*\)/gi, "color-mix");
  const found: Ink[] = [];
  for (const match of text.matchAll(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    let hex = match[1]!;
    if (hex.length === 3) hex = hex.split("").map((part) => part + part).join("");
    found.push({ hex: `#${hex.slice(0, 6)}`, alpha: hex.length === 8 ? Number.parseInt(hex.slice(6), 16) / 255 : 1 });
  }
  for (const match of text.matchAll(/rgba?\(([^)]+)\)/gi)) {
    const parts = match[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3) {
      found.push({
        hex: `#${parts.slice(0, 3).map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`,
        alpha: parts.length > 3 ? parts[3]! : 1,
      });
    }
  }
  return found;
}

/** Worst contrast between an ink and any colour a background paints, for one room. */
function worst(value: string, background: string, vars: Map<string, string>) {
  const fg = resolve(value, vars);
  const bg = resolve(background, vars);
  if (fg === null || bg === null) return null;
  const front = inks(fg).filter((ink) => ink.alpha >= 0.9);
  const back = inks(bg).filter((ink) => ink.alpha >= 0.9);
  if (!front.length || !back.length) return null;
  let worst: { ratio: number; ink: string; face: string } | null = null;
  for (const ink of front) {
    for (const face of back) {
      const ratio = contrast(ink.hex, face.hex);
      if (!worst || ratio < worst.ratio) worst = { ratio, ink: ink.hex, face: face.hex };
    }
  }
  return worst;
}

/** The token pair a selector writes, read from the rule itself rather than copied here. */
function pairFor(selector: string, ink: string, background: string, vars: Map<string, string>) {
  const rule = rules.find((candidate) => candidate.selector === selector);
  expect(rule, `no rule for ${selector}`).toBeDefined();
  const decl = (name: string) => rule!.decls.find(([key]) => key === name)?.[1];
  const inkValue = decl("color");
  const backgroundValue = decl("background") ?? decl("background-color");
  expect(inkValue, `${selector} writes no colour`).toBeDefined();
  expect(backgroundValue, `${selector} writes no background`).toBeDefined();
  // The rule has to be the one this test thinks it is: the ink and the face it names.
  expect(inkValue).toContain(ink);
  expect(backgroundValue).toContain(background);
  const measured = worst(inkValue!, backgroundValue!, vars);
  expect(measured, `${selector} could not be measured`).not.toBeNull();
  return measured!;
}

const TAB = "nav button:active, nav button[aria-current], .tabs button:active, .tabs button[aria-pressed=\"true\"]";
const TAB_REST = "nav button, .tabs button";
const TAB_HOVER = "nav button:hover, .tabs button:hover";
const WORDS = 4.5;

describe("the ink a face is written in", () => {
  it("writes the active tab's label in ink that does not follow the room", () => {
    // The pressed face is the same dark gradient in both rooms. An ink that follows the room is
    // dark in a lit room, which is what made the active label disappear for a release.
    expect(light.get("--tab-face-pressed")).toBe(dark.get("--tab-face-pressed"));
    expect(light.get("--tab-ink-pressed")).toBe(dark.get("--tab-ink-pressed"));
  });

  it("measures the active tab's label against the pressed face, in both rooms", () => {
    for (const room of rooms) {
      const measured = pairFor(TAB, "--tab-ink-pressed", "--tab-face-pressed", room.vars);
      expect(
        measured.ratio,
        `${room.name}: the active tab label ${measured.ink} on ${measured.face} is ${measured.ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(WORDS);
    }
  });

  it("measures the other two states of the same key, in both rooms", () => {
    for (const room of rooms) {
      const rest = pairFor(TAB_REST, "--tab-ink", "--tab-face", room.vars);
      expect(rest.ratio, `${room.name}: a resting tab label is ${rest.ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(WORDS);
      const hover = pairFor(TAB_HOVER, "--tab-ink-live", "--tab-face-hover", room.vars);
      expect(hover.ratio, `${room.name}: a hovered tab label is ${hover.ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(WORDS);
    }
  });

  it("writes the header readout in ink that clears the floor on its own recess", () => {
    // The readout is small text on --color-surface-inset. Secondary ink is 3.60:1 there in a lit
    // room: wrong in both rooms at once, because both tokens move together.
    for (const room of rooms) {
      const measured = pairFor(".readout", "--color-ink", "--color-surface-inset", room.vars);
      expect(
        measured.ratio,
        `${room.name}: the readout ${measured.ink} on ${measured.face} is ${measured.ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(WORDS);
    }
  });

  it("can go red: the room's own ink on the pressed face is the bug", () => {
    for (const room of rooms.filter((candidate) => candidate.name === "light")) {
      const roomInk = resolve("var(--color-ink)", room.vars)!;
      const face = resolve("var(--tab-face-pressed)", room.vars)!;
      const measured = worst(roomInk, face, room.vars)!;
      // This is the exact pairing the release shipped. If it ever clears the floor, this test has
      // stopped describing the fault it exists for.
      expect(measured.ratio).toBeLessThan(3);
    }
  });

  it("writes the local album's J-card in ink that does not invert on stock that does not either", () => {
    for (const room of rooms) {
      const measured = pairFor(".album-jcard", "--on-object", "--object-paper", room.vars);
      expect(
        measured.ratio,
        `${room.name}: the J-card's name ${measured.ink} on ${measured.face} is ${measured.ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(WORDS);
    }
  });
});

describe("every colour the stylesheets paint on a background they set", () => {
  it("keeps the words visible in both rooms", () => {
    const offenders: string[] = [];
    let measured = 0;
    for (const rule of rules) {
      if (rule.selector.startsWith(":root")) continue;
      const inkValue = rule.decls.find(([name]) => name === "color")?.[1];
      const backgroundValue =
        rule.decls.find(([name]) => name === "background")?.[1] ??
        rule.decls.find(([name]) => name === "background-color")?.[1];
      if (!inkValue || !backgroundValue) continue;
      for (const room of rooms) {
        const result = worst(inkValue, backgroundValue, room.vars);
        if (!result) continue;
        measured += 1;
        if (result.ratio < 3) {
          offenders.push(
            `${room.name}: ${rule.sheet} ${rule.selector.slice(0, 70)} — ${result.ink} on ${result.face} is ${result.ratio.toFixed(2)}:1`,
          );
        }
      }
    }
    // A resolver that stopped resolving would pass this test by measuring nothing.
    expect(measured).toBeGreaterThanOrEqual(50);
    expect(offenders, `\n${offenders.join("\n")}\n`).toEqual([]);
  });
});
