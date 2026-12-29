import { describe, expect, it } from "vitest";

import { findVersionConstant, withVersion } from "./sync-landing-version.mjs";

/** A page shaped like docs/index.html: one constant, three places that render it. */
const page = (version) =>
  `x={tauriPrereq:"https://v2.tauri.app/start/prerequisites/"},Bu="${version}",cp="http://127.0.0.1:8899/callback";` +
  `jsxs("span",{children:["v",Bu," — tray player, lyrics by ISRC"]});` +
  `jsxs("a",{children:[" Download v",Bu," "]});` +
  `jsxs("p",{children:["Windows · v",Bu," · MIT"]});`;

describe("the landing page's version", () => {
  it("reads the version the page renders", () => {
    expect(findVersionConstant(page("0.9.1")).version).toBe("0.9.1");
  });

  it("writes a new version and leaves the rest of the page alone", () => {
    const before = page("0.9.1");
    const after = withVersion(before, "0.10.0");
    expect(after).toBe(before.replace('Bu="0.9.1"', 'Bu="0.10.0"'));
    expect(after.length).toBe(before.length + 1);
  });

  it("fails when the page renders two different constants", () => {
    const split = page("0.9.1").replace('["Windows · v",Bu,', '["Windows · v",Bv,');
    expect(() => findVersionConstant(split)).toThrow(/more than one constant/);
  });

  it("fails when a render site is gone", () => {
    const gutted = page("0.9.1").replace('[" Download v",Bu," "]', '"Download"');
    expect(() => findVersionConstant(gutted)).toThrow(/all three places/);
  });

  it("refuses something that is not a version", () => {
    expect(() => withVersion(page("0.9.1"), "0.10")).toThrow(/not a version/);
  });
});

describe("the README's version", () => {
  it("reads the line a reader sees", async () => {
    const { readmeVersion } = await import("./sync-landing-version.mjs");
    expect(readmeVersion("# Cassette\n\nCurrent version: 0.11.3.\n")).toBe("0.11.3");
  });

  it("refuses a README that stopped carrying the line", async () => {
    const { readmeVersion } = await import("./sync-landing-version.mjs");
    expect(() => readmeVersion("# Cassette\n\nVersion 1.2.3\n")).toThrow(/Current version/);
  });

  it("writes package.json's version into it", async () => {
    const { withReadmeVersion } = await import("./sync-landing-version.mjs");
    expect(withReadmeVersion("Current version: 0.11.0.\n", "0.11.3")).toBe("Current version: 0.11.3.\n");
  });
});
