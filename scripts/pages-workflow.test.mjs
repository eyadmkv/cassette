import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflow = readFileSync(join(root, ".github/workflows/pages.yml"), "utf8");

/** Just the `on:` block, which is all this file is about. */
const triggers = workflow.slice(workflow.indexOf("\non:"), workflow.indexOf("\npermissions:"));

describe("the landing page deploy", () => {
  it("runs when a release tag is pushed", () => {
    expect(triggers).toMatch(/tags:\s*\["v\*"\]/);
  });

  it("runs when the page itself changes on main", () => {
    expect(triggers).toMatch(/branches:\s*\["main"\]/);
    expect(triggers).toMatch(/- "docs\/\*\*"/);
  });

  it("does not run for a version bump on its own", () => {
    // The page says what a visitor can download, and a version in package.json is not a release.
    // Following the bump means a release that fails leaves the page advertising a build nobody can
    // get; the tag is the definition of released, so the tag is what redeploys this.
    expect(triggers).not.toMatch(/package\.json/);
  });

  it("writes the page's version from package.json before packaging it", () => {
    const sync = workflow.indexOf("node scripts/sync-landing-version.mjs");
    const upload = workflow.indexOf("upload-pages-artifact");
    expect(sync).toBeGreaterThan(-1);
    expect(upload).toBeGreaterThan(sync);
  });
});
