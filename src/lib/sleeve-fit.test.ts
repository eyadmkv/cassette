import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The sleeve rule: a sleeve in a square box is drawn `cover`; `contain` belongs only to a box that
 * is not square. On the app as it stands that is exactly one box, the cassette's spine.
 *
 * The rule is worth pinning because it is invisible. Every Spotify cover is square and almost every
 * box in the app is square, so `cover` and `contain` draw the same picture there; a box could be
 * changed from one to the other, or a new sleeve box added with the wrong one, and no screenshot
 * would show it. What does show it is a local file's embedded art, which can be any shape.
 *
 * This test reads the stylesheets rather than the DOM. jsdom does no layout, so a component test
 * cannot tell a square box from a tall one. What it can do is hold every box that draws artwork to
 * the rule at once, and refuse a new one until it is classified.
 */

const SRC = new URL("..", import.meta.url).pathname;

type Decls = Map<string, string>;

const parse = (file: string): Map<string, Decls> => {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = new Map<string, Decls>();
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: Decls = new Map();
    for (const decl of match[2].split(";")) {
      const at = decl.indexOf(":");
      if (at > 0) decls.set(decl.slice(0, at).trim(), decl.slice(at + 1).trim());
    }
    for (const selector of match[1].split(",")) {
      const key = selector.trim().replace(/\s+/g, " ");
      if (key && !rules.has(key)) rules.set(key, decls);
    }
  }
  return rules;
};

const sheets = new Map<string, Map<string, Decls>>();
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : walk(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
for (const file of walk(SRC)) sheets.set(relative(SRC, file), parse(file));

const decls = (sheet: string, selector: string): Decls => {
  const rule = sheets.get(sheet)?.get(selector);
  if (!rule) throw new Error(`no rule for ${selector} in ${sheet}`);
  return rule;
};

/** Square, not square, or undefined when the box's own declarations do not say. */
const shape = (sheet: string, selector: string, seen = new Set<string>()): boolean | undefined => {
  const key = `${sheet} ${selector}`;
  if (seen.has(key)) return undefined;
  seen.add(key);
  const rule = decls(sheet, selector);
  if (rule.get("aspect-ratio") === "1") return true;
  const width = rule.get("width");
  const height = rule.get("height");
  const fixed = (value: string | undefined) => value !== undefined && /^-?[\d.]+px$/.test(value);
  if (fixed(width) && fixed(height)) return width === height;
  // A box that fills its parent is whatever shape its parent is.
  const fills = (value: string | undefined) => value !== undefined && value.includes("100%");
  if (fills(width) && fills(height)) return parentShape(sheet, selector, seen);
  return undefined;
};

const parents: Record<string, string> = {
  ".mini-cover img": ".mini-cover",
  ".detail-sleeve img": ".detail-stack",
  ".crate-art": ".crate-slot",
  ".flight-spine-art": ".flight-cassette-back",
};

const parentShape = (sheet: string, selector: string, seen: Set<string>): boolean | undefined => {
  const parent = parents[selector];
  if (!parent) return undefined;
  const rule = decls(sheet, parent);
  if (rule.get("inset") === "0") {
    // Fills its own parent, so it is that parent's shape: the cassette is 600x382.
    return shape(sheet, ".flight-cassette", seen);
  }
  return shape(sheet, parent, seen);
};

type Box = { sheet: string; selector: string; square: boolean | "measured" };

/**
 * Every rule in the app that draws a sleeve's artwork. A new one has to be added here, with its
 * shape, before the suite goes green again.
 */
const boxes: Box[] = [
  { sheet: "shelf.css", selector: ".tape-art", square: true },
  { sheet: "styles.css", selector: ".tape-label img", square: true },
  { sheet: "styles.css", selector: ".playlist aside img", square: true },
  { sheet: "styles.css", selector: ".card-open img", square: true },
  // The same rule draws the empty card, which has no picture but takes the same box.
  { sheet: "styles.css", selector: ".card-blank", square: true },
  { sheet: "styles.css", selector: ".detail-grid aside img", square: true },
  { sheet: "styles.css", selector: ".s-lead-art", square: true },
  { sheet: "styles.css", selector: ".s-thumb", square: true },
  { sheet: "styles.css", selector: ".artist-sleeve", square: true },
  { sheet: "album.css", selector: ".record-sleeve img", square: true },
  { sheet: "liked-panes.css", selector: ".detail-art", square: true },
  { sheet: "liked-panes.css", selector: ".detail-sleeve img", square: true },
  { sheet: "mini-player.css", selector: ".mini-cover img", square: true },
  // The crate slot's shape is laid out rather than declared: measured 558x558 at 1440x790. If the
  // crate's proportions ever change, re-derive this entry first - the test cannot.
  { sheet: "crate.css", selector: ".crate-art", square: "measured" },
  // The spine is the one box that is not square: a cassette edge, 113x156 on the deck.
  { sheet: "shelf.css", selector: ".flight-spine-art", square: false },
];

const fit = (sheet: string, selector: string) => decls(sheet, selector).get("object-fit");

describe("a sleeve in a square box is drawn cover", () => {
  it.each(boxes.filter((box) => box.square !== false))("$selector fills its box", (box) => {
    expect(fit(box.sheet, box.selector)).toBe("cover");
  });

  it("the one box that is not square keeps contain", () => {
    const spine = boxes.find((box) => box.square === false)!;
    expect(fit(spine.sheet, spine.selector)).toBe("contain");
  });

  it("no sleeve box has drifted into the other rule's shape", () => {
    const wrong = boxes
      .filter((box) => box.square !== "measured")
      .filter((box) => shape(box.sheet, box.selector) !== box.square)
      .map((box) => `${box.selector} (${box.sheet}) is declared ${shape(box.sheet, box.selector) ? "square" : "not square"}, listed as ${box.square ? "square" : "not square"}`);
    expect(wrong).toEqual([]);
  });

  it("classifies every rule in the app that draws artwork", () => {
    const known = new Set(boxes.map((box) => `${box.sheet} ${box.selector}`));
    const unclassified: string[] = [];
    for (const [sheet, rules] of sheets) {
      for (const [selector, rule] of rules) {
        if (rule.has("object-fit") && !known.has(`${sheet} ${selector}`)) {
          unclassified.push(`${sheet}: ${selector} sets object-fit: ${rule.get("object-fit")}`);
        }
      }
    }
    expect(unclassified).toEqual([]);
  });
});
