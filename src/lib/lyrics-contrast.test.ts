import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mixPalette } from "./oklch";
import {
  contrast, DEFAULT_PALETTE, hexToRgb, hslToHex, LABEL_PAPER, paletteFromSamples,
  TEXT_MIN_CONTRAST, TEXT_PAPER, type Palette, type Rgb,
} from "./palette";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../lyrics.css");
const root = read("../styles.css");
const token = (name: string) => root.match(new RegExp(`${name}: (#[0-9a-f]{6})`))![1]!;

/** The panel's paper, the plain surface it falls back to, and the label paper. */
const panel = `#${hexToRgb(token("--color-surface"))
  .map((channel) => Math.round(channel * 0.88 + 255 * 0.12).toString(16).padStart(2, "0"))
  .join("")}`;
const papers = [panel, TEXT_PAPER, LABEL_PAPER];

const covers: Palette[] = [DEFAULT_PALETTE];
for (let hue = 0; hue < 360; hue += 5) {
  for (const lightness of [0.3, 0.5, 0.7, 0.88]) {
    const sample = hexToRgb(hslToHex(hue, 0.9, lightness));
    covers.push(paletteFromSamples(Array.from({ length: 64 }, (): Rgb => sample)));
  }
}

const clears = (colour: string) => {
  for (const paper of papers) expect(contrast(colour, paper)).toBeGreaterThanOrEqual(TEXT_MIN_CONTRAST);
};

describe("words in the lyrics panel", () => {
  it("measures against the surface and default the stylesheet ships", () => {
    expect(token("--color-surface")).toBe(TEXT_PAPER);
    expect(css).toContain(`--color-accent-text: ${DEFAULT_PALETTE.accentText};`);
  });

  it("can read the accent as text whatever the cover", () => {
    for (const cover of covers) clears(cover.accentText);
  });

  it("stays readable while one cover's colour turns into another's", () => {
    for (let index = 1; index < covers.length; index += 7) {
      const from = covers[index]!;
      const to = covers[(index * 37) % covers.length]!;
      for (let t = 0; t <= 1; t += 0.05) clears(mixPalette(from, to, t).accentText);
    }
  });

  /** A share of ink as it lands on a paper. */
  const inkOver = (name: string, paper: string) => {
    const share = Number(css.match(new RegExp(`${name}: color-mix\\(in srgb, var\\(--color-ink\\) (\\d+)%`))![1]) / 100;
    const under = hexToRgb(paper);
    return `#${hexToRgb(token("--color-ink"))
      .map((channel, i) => Math.round(channel * share + under[i]! * (1 - share)).toString(16).padStart(2, "0"))
      .join("")}`;
  };

  it("never thins the ink below the floor", () => {
    for (const paper of papers) {
      for (const name of ["--lyric-upcoming", "--lyric-credit"]) {
        expect(contrast(inkOver(name, paper), paper)).toBeGreaterThanOrEqual(TEXT_MIN_CONTRAST);
      }
    }
  });

  it("reads sung words first, then upcoming lines, then credits", () => {
    for (const paper of papers) {
      const sung = Math.min(...covers.map((cover) => contrast(cover.accentText, paper)));
      const upcoming = contrast(inkOver("--lyric-upcoming", paper), paper);
      const credit = contrast(inkOver("--lyric-credit", paper), paper);
      // Margins, not just order: a few hundredths apart would read as one tone.
      expect(sung - upcoming).toBeGreaterThanOrEqual(0.8);
      expect(upcoming - credit).toBeGreaterThanOrEqual(0.25);
    }
    expect(css).toMatch(/\.lyrics-line \{[^}]*color: var\(--lyric-upcoming\);/);
    expect(css).toMatch(/\.lyrics-credit \{[^}]*color: var\(--lyric-credit\);/);
  });

  /** The line being sung is printed on the cassette's own label, whose paper is LABEL_PAPER
      (#f7f8f8, the fill of the label rect in src/Cassette.tsx). A cover repaints the spine, the
      wood and the accent, never this paper, so light and dark covers land on the same one. */
  it("reads the line on the tape's label as full ink on the label's own paper", () => {
    expect(LABEL_PAPER).toBe("#f7f8f8");
    expect(contrast(token("--on-object"), LABEL_PAPER)).toBeGreaterThanOrEqual(TEXT_MIN_CONTRAST);
    // Half ink would not clear it on this paper, so the test can go red: the line is written in
    // full ink rather than one of the sheet's thinned greys.
    const ink = hexToRgb(token("--on-object"));
    const paper = hexToRgb(LABEL_PAPER);
    const half = `#${ink.map((channel, i) => Math.round(channel * 0.5 + paper[i]! * 0.5).toString(16).padStart(2, "0")).join("")}`;
    expect(contrast(half, LABEL_PAPER)).toBeLessThan(TEXT_MIN_CONTRAST);
    expect(root).toMatch(/\.label-text \.label-line \{[^}]*color: var\(--on-object\);/);
    // One line, a fixed height: a line changing cannot resize the label.
    expect(root).toMatch(/\.label-text \.label-line \{[^}]*white-space: nowrap;/);
    expect(root).toMatch(/\.label-text \.label-line \{[^}]*height: 18px;/);
  });

  it("colours words only with the text accent or a floored ink", () => {
    const colours = [...css.matchAll(/(?<![-\w])color: ([^;]+);/g)].map((match) => match[1]!.replace(/ }$/, ""));
    const allowed = ["var(--color-ink)", "var(--color-accent-text)", "var(--lyric-upcoming)", "var(--lyric-credit)", "transparent", "inherit"];
    for (const colour of colours) expect(allowed).toContain(colour.split(" }")[0]);
  });
});
