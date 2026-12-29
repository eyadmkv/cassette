import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mixPalette } from "./oklch";
import {
  accentAsText, contrast, DEFAULT_PALETTE, hexToRgb, hslToHex, LABEL_PAPER, paletteFromSamples,
  SUNG_CONTRAST, TEXT_MIN_CONTRAST, TEXT_PAPER, TEXT_PAPER_DARK, type Palette, type Rgb,
} from "./palette";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../lyrics.css");
const root = read("../styles.css");
const token = (name: string) => root.match(new RegExp(`${name}: (#[0-9a-f]{6})`))![1]!;
/** The dark theme's own tokens: the sheet is a different paper there, so it needs its own numbers. */
const dark = root.match(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/)![1]!;
const darkToken = (name: string) => dark.match(new RegExp(`${name}: (#[0-9a-f]{6})`))![1]!;

/** The panel's paper: the surface with 12% white mixed in, which is what the sheet paints. */
const paperOn = (surface: string) => `#${hexToRgb(surface)
  .map((channel) => Math.round(channel * 0.88 + 255 * 0.12).toString(16).padStart(2, "0"))
  .join("")}`;
const panel = paperOn(token("--color-surface"));
const panelDark = paperOn(darkToken("--color-surface"));
/** The shares the sheet actually mixes its quiet inks at, read from the stylesheet, not copied. */
const darkCss = css.match(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/)![1]!;
const shareOf = (pattern: RegExp) => Number(css.match(pattern)![1]) / 100;
/** Each room: the paper its words are read on, its ink, and the shares its quiet inks are mixed at. */
const rooms = [
  {
    name: "light",
    paper: panel,
    ink: token("--color-ink"),
    upcoming: shareOf(/--lyric-upcoming-share, (\d+)%/),
    credit: shareOf(/--lyric-credit-share, (\d+)%/),
  },
  {
    name: "dark",
    paper: panelDark,
    ink: darkToken("--color-ink"),
    upcoming: shareOf(new RegExp("--lyric-upcoming-share: (\\d+)%")),
    credit: shareOf(new RegExp("--lyric-credit-share: (\\d+)%")),
  },
];

const covers: Palette[] = [DEFAULT_PALETTE];
for (let hue = 0; hue < 360; hue += 5) {
  for (const lightness of [0.3, 0.5, 0.7, 0.88]) {
    const sample = hexToRgb(hslToHex(hue, 0.9, lightness));
    covers.push(paletteFromSamples(Array.from({ length: 64 }, (): Rgb => sample)));
  }
}

describe("words in the lyrics panel", () => {
  it("measures against the surface and default the stylesheet ships", () => {
    expect(token("--color-surface")).toBe(TEXT_PAPER);
    // The constant the deck measures its ink against has to be the paper the sheet paints, or the
    // words are measured on a paper nobody is looking at.
    expect(TEXT_PAPER_DARK).toBe(panelDark);
    expect(darkCss).toContain("--color-accent-text: #ffa595;");
    expect(css).toContain(`--color-accent-text: ${DEFAULT_PALETTE.accentText};`);
  });

  it("can read the accent as text whatever the cover, on the paper that is there", () => {
    for (const room of rooms) {
      for (const cover of covers) {
        expect(contrast(accentAsText(cover.accent, room.paper), room.paper)).toBeGreaterThanOrEqual(SUNG_CONTRAST);
      }
    }
  });

  it("does not measure a cover's ink on a paper it is never read on", () => {
    // The same negative control for the sung ink: an accent floored on paper is invisible on the
    // dark sheet, which is why the palette is measured per room rather than once.
    const paperInk = accentAsText(DEFAULT_PALETTE.accent, TEXT_PAPER);
    expect(contrast(paperInk, panelDark)).toBeLessThan(SUNG_CONTRAST);
  });

  it("stays readable while one cover's colour turns into another's", () => {
    for (const room of rooms) {
      for (let index = 1; index < covers.length; index += 7) {
        const from = covers[index]!;
        const to = covers[(index * 37) % covers.length]!;
        for (let t = 0; t <= 1; t += 0.05) {
          const blended = mixPalette(from, to, t).accentText;
          expect(contrast(accentAsText(blended, room.paper), room.paper)).toBeGreaterThanOrEqual(SUNG_CONTRAST);
        }
      }
    }
  });

  /** A share of ink as it lands on a paper. */
  const inkOver = (share: number, ink: string, paper: string) => {
    const under = hexToRgb(paper);
    return `#${hexToRgb(ink)
      .map((channel, i) => Math.round(channel * share + under[i]! * (1 - share)).toString(16).padStart(2, "0"))
      .join("")}`;
  };

  it("never thins the ink below the floor, in either room", () => {
    for (const room of rooms) {
      for (const share of [room.upcoming, room.credit]) {
        expect(contrast(inkOver(share, room.ink, room.paper), room.paper)).toBeGreaterThanOrEqual(TEXT_MIN_CONTRAST);
      }
    }
  });

  it("can prove the share that reads in a lit room does not carry over", () => {
    // The negative control: the light theme's 63% of ink, painted on the dark sheet, is the exact
    // failure this test exists to catch. If this ever clears, the test has stopped measuring.
    const light = rooms[0]!;
    const dark = rooms[1]!;
    expect(contrast(inkOver(light.upcoming, dark.ink, dark.paper), dark.paper)).toBeLessThan(TEXT_MIN_CONTRAST);
  });

  it("reads sung words first, then upcoming lines, then credits", () => {
    for (const room of rooms) {
      const sung = Math.min(...covers.map((cover) => contrast(accentAsText(cover.accent, room.paper), room.paper)));
      const upcoming = contrast(inkOver(room.upcoming, room.ink, room.paper), room.paper);
      const credit = contrast(inkOver(room.credit, room.ink, room.paper), room.paper);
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
    // The same line becomes a button when it is the way into the sheet, and the button carries its
    // own colour rule: a second rule naming the interface ink would be invisible on this paper.
    expect(root).toMatch(/\.label-text button\.label-line-open \{[^}]*color: var\(--on-object\);/);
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
