// @vitest-environment jsdom
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type * as ProviderModule from "./lib/lyrics/provider";
import type { LyricsResult } from "./lib/lyrics/provider";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;

// Two lines from a real lrc.red sheet: one Arabic with word timing, one Latin. The parser is the
// real one; only the walk that would fetch the sheet is replaced.
const SHEET = [
  "[00:24.01]<00:24.01>الدنيا <00:24.70>مش <00:25.01>فاكراك",
  "[00:30.00]<00:30.00>Is <00:30.32>it <00:30.54>wickedness",
].join("\n");

vi.mock("./lib/lyrics/provider", async (importOriginal) => {
  const actual = await importOriginal<typeof ProviderModule>();
  const base = { source: "lrc.red", sourceHref: "https://lrc.red/s/probe", format: "lrc", lyrics: SHEET };
  const result = { ...base, lines: actual.parseLyrics(base) } as LyricsResult;
  return {
    ...actual,
    fetchLyricsOutcome: async () => ({ state: "found", result }),
    fetchLyricsCandidates: async () => [],
  };
});

async function render() {
  const { LyricsPanel } = await import("./LyricsPanel");
  const track = {
    id: "spotify:track:probe", title: "تروح لمين", artist: "Lege-Cy", album: "probe",
    durationMs: 200_000, primaryArtist: "Lege-Cy",
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(LyricsPanel, { track, anchor: null, playing: false, onSeek: () => undefined, open: true }));
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  const lines = Array.from(host.querySelectorAll("p.lyrics-line"));
  return {
    host,
    arabic: lines.find((line) => (line.textContent ?? "").includes("الدنيا")),
    latin: lines.find((line) => (line.textContent ?? "").includes("wickedness")),
  };
}

describe("the word separator", () => {
  it("is a real space between the spans on a right-to-left line", async () => {
    const { arabic } = await render();
    expect(arabic).toBeTruthy();
    const line = arabic!;
    const spans = Array.from(line.querySelectorAll("span.lyrics-word"));
    const textNodes = Array.from(line.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE);
    expect(spans).toHaveLength(3);
    expect(line.getAttribute("dir")).toBe("rtl");
    // One space per boundary, each its own node outside the spans: the shaper measures the gap
    // from the glyphs, and a space inside a span would change the width of the emphasised word.
    expect(textNodes).toHaveLength(2);
    for (const node of textNodes) expect(node.nodeValue).toBe(" ");
    spans.forEach((span) => expect((span.textContent ?? "").trim()).toBe(span.textContent));
  });

  it("leaves a left-to-right line with no text nodes between the spans", async () => {
    const { latin } = await render();
    expect(latin).toBeTruthy();
    const line = latin!;
    expect(line.getAttribute("dir")).toBe("ltr");
    expect(Array.from(line.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE)).toHaveLength(0);
    expect(line.querySelectorAll("span.lyrics-word")).toHaveLength(3);
  });

  it("keeps the spaces out of the label a screen reader reads", async () => {
    const { arabic } = await render();
    const label = arabic!.getAttribute("aria-label") ?? "";
    // The label carries the line as the sheet wrote it: one space between words, none doubled.
    expect(label).toBe("الدنيا مش فاكراك, 0:24");
    expect(label.includes("  ")).toBe(false);
  });
});
