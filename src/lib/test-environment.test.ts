import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every test file that names an environment has to find the package behind it.
 *
 * When a package is missing, vitest does not fail that file: it drops it and prints
 * "Test Files 74 passed" above a separate unhandled-error line. Anyone reading the summary, or a
 * script that greps it, sees a green run that never ran the file. That is how Crate.test.ts fell
 * out of the run on a machine without jsdom while the suite still reported green.
 *
 * This test walks the test files, reads the environment each one asks for, and fails if the
 * package behind it cannot be resolved. A dropped file then shows up as a failing test in the
 * summary line rather than as a note underneath it.
 */
const requireFrom = createRequire(import.meta.url);
const ROOT = path.resolve(__dirname, "..");

/** The packages vitest's environment names are served by. */
const PACKAGE: Record<string, string> = {
  jsdom: "jsdom",
  "happy-dom": "happy-dom",
  "edge-runtime": "@edge-runtime/vm",
};

function testFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      found.push(...testFiles(full));
    } else if (entry.name.endsWith(".test.ts")) {
      found.push(full);
    }
  }
  return found;
}

/** The environment a file asks for, from the docblock line that names one. */
function declaredEnvironment(file: string): string | null {
  const match = readFileSync(file, "utf8").match(/^\/\/\s*@vitest-environment\s+([a-z-]+)\s*$/m);
  return match ? match[1] : null;
}

describe("the test environment", () => {
  const files = testFiles(ROOT);
  const wanted = files
    .map((file) => ({ file: path.relative(ROOT, file), environment: declaredEnvironment(file) }))
    .filter((entry): entry is { file: string; environment: string } => entry.environment !== null && entry.environment !== "node");

  it("finds the test files that name an environment", () => {
    // If this ever goes empty the gate below would pass by having nothing to check, which is the
    // failure it exists to prevent.
    expect(wanted.length).toBeGreaterThan(0);
  });

  it.each(wanted.map((entry) => [entry.file, entry.environment] as const))(
    "has the package behind the environment %s names (%s)",
    (_file, environment) => {
      const packageName = PACKAGE[environment] ?? environment;
      expect(
        () => requireFrom.resolve(packageName),
        `${_file} asks for the ${environment} environment and ${packageName} cannot be resolved, so vitest would drop the file instead of failing it`,
      ).not.toThrow();
    },
  );
});
