import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const tsconfig = JSON.parse(readFileSync(join(root, "tsconfig.json"), "utf8"));

/**
 * The trap this guards: the root tsconfig is a solution-style project, so bare `tsc --noEmit`
 * checks nothing and exits 0. A branch was reported typecheck-clean all day by that command while
 * two required props were missing. These tests fail if anyone makes the trap easier to fall into.
 */
describe("the type check that CI runs", () => {
  it("is the one that builds the referenced projects", () => {
    expect(pkg.scripts.typecheck).toContain("-b");
    expect(pkg.scripts.typecheck).not.toMatch(/tsc\s+--noEmit/);
  });

  it("is what CI calls, rather than a bare tsc", () => {
    expect(ci).toContain("run: npm run typecheck");
    expect(ci).not.toMatch(/run: npx tsc --noEmit/);
  });

  it("is proved to read the source, because a solution project checks nothing on its own", () => {
    // The root config is the trap: an empty `files` array with references is legal and silent.
    expect(tsconfig.files).toEqual([]);
    expect(tsconfig.references.length).toBeGreaterThan(0);
    // And CI must assert the count, or a job that does no work passes by doing no work.
    expect(ci).toContain("Prove the typecheck reads the source");
    expect(ci).toMatch(/count.*-lt 50/);
  });
});
