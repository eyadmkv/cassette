import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LIKED_SHELL, LIKED_SHELL_DEEP, TopTape } from "./TopTape";

const tape = (props: Partial<Parameters<typeof TopTape>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(TopTape, { count: 12, total: 248, progress: 0.34, spinning: false, ...props }),
  );

describe("the cassette above the list", () => {
  it("is the collection's own tape until a record stands for it", () => {
    const markup = tape();
    expect(markup).toContain("Liked songs");
    expect(markup).toContain("12 of 248 songs");
    expect(markup).toContain(`--liked-shell:${LIKED_SHELL}`);
    expect(markup).toContain(`--liked-shell-deep:${LIKED_SHELL_DEEP}`);
  });

  it("takes both ends of its shell from the record it is standing for", () => {
    // One colour from the cover and the other left at the collection's gold is what made a
    // hovered tape look like two tapes stacked, so both are set or neither is.
    const markup = tape({ shell: "#2f6f6a", shellDeep: "#17403d" });
    expect(markup).toContain("--liked-shell:#2f6f6a");
    expect(markup).toContain("--liked-shell-deep:#17403d");
    expect(markup).not.toContain(LIKED_SHELL_DEEP);
  });

  it("puts the record it is standing for on its label", () => {
    const markup = tape({ title: "Ya Waladi (Gene)", subtitle: "Omar Harf" });
    expect(markup).toContain(">Ya Waladi (Gene)<");
    expect(markup).toContain(">Omar Harf<");
    expect(markup).not.toContain("12 of 248 songs");
  });

  it("names the record it is standing for to a screen reader too", () => {
    const markup = tape({ title: "Ya Waladi (Gene)", subtitle: "Omar Harf" });
    expect(markup).toContain("aria-label=\"Ya Waladi (Gene), Omar Harf\"");
  });
});
