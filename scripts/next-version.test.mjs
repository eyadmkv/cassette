import { describe, expect, it } from "vitest";
import { classify, isFurniture, nextVersion } from "./next-version.mjs";

const commit = (subject, body = "") => ({ subject, body });

describe("nextVersion", () => {
  it("refuses a tag whose only changes are documentation", () => {
    const outcome = nextVersion("0.3.6", [commit("docs: write the roadmap down")], ["ROADMAP.md", "docs/DESIGN_SYSTEM.md"]);
    expect(outcome.refused).toMatch(/documentation/);
    expect(outcome.version).toBeUndefined();
  });

  it("bumps the patch for one fix", () => {
    expect(nextVersion("0.3.6", [commit("fix: stop the sheet at the last line")], ["src/lyrics.css"]).version).toBe("0.3.7");
  });

  it("bumps the minor for one feat", () => {
    expect(nextVersion("0.3.6", [commit("feat: show the sung line on the tape")], ["src/NowPlaying.tsx"]).version).toBe("0.4.0");
  });

  it("takes the largest bump in the range", () => {
    const commits = [commit("fix: one"), commit("feat: two"), commit("docs: three")];
    expect(nextVersion("0.3.6", commits, ["src/a.ts", "ROADMAP.md"]).version).toBe("0.4.0");
  });

  it("bumps the major when a commit says it breaks", () => {
    expect(nextVersion("0.3.6", [commit("feat!: drop the old engine")], ["src/a.ts"]).version).toBe("1.0.0");
    expect(nextVersion("0.3.6", [commit("chore: tidy", "BREAKING CHANGE: the API moved")], ["src/a.ts"]).version).toBe("1.0.0");
  });

  it("refuses when nothing has changed", () => {
    expect(nextVersion("0.3.6", [], []).refused).toMatch(/nothing has changed/);
  });

  it("refuses when nothing in the range asks for a version", () => {
    expect(nextVersion("0.3.6", [commit("chore: tidy the lockfile")], ["package-lock.json"]).refused).toMatch(/no feat, fix or refactor/);
  });
});

describe("classify and isFurniture", () => {
  it("reads the prefix and the breaking marker", () => {
    expect(classify("fix(lyrics): keep the plain text")).toEqual({ kind: "fix", breaking: false, neutral: false });
    expect(classify("feat!: new shelf")).toEqual({ kind: "feat", breaking: true, neutral: false });
    expect(classify("Write down where Cassette is going")).toEqual({ kind: null, breaking: false, neutral: false });
    expect(classify("Cassette 0.3.6")).toEqual({ kind: null, breaking: false, neutral: true });
  });

  it("counts markdown, docs and licence files as furniture", () => {
    expect(isFurniture("ROADMAP.md")).toBe(true);
    expect(isFurniture("docs/DESIGN_SYSTEM.md")).toBe(true);
    expect(isFurniture("LICENSE")).toBe(true);
    expect(isFurniture("src/lyrics.css")).toBe(false);
  });
});
