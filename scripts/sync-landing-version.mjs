#!/usr/bin/env node
/**
 * The landing page's version is package.json's version.
 *
 *   node scripts/sync-landing-version.mjs           # write package.json's version into docs/index.html
 *   node scripts/sync-landing-version.mjs --check   # fail when the page and package.json disagree
 *
 * docs/index.html is a hand-built bundle published straight out of docs/, with no build step in
 * front of it. The version lives in one constant (`Bu="0.10.0"`), and the badge, the download
 * button and the footer all render that constant, so the page can only go stale in one place.
 * The Pages workflow runs this before it packages the page: a release that bumps package.json
 * takes the page with it, instead of leaving it advertising whatever version was typed there last.
 *
 * The constant is found through the three places that render it, not by its name: a rebuild of
 * the bundle renames the variable, but it still has to put the version in the badge, on the
 * button and in the footer. If any of those disappear, this fails rather than guessing.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The three places the page renders the version, each one naming the constant it reads. */
const RENDER_SITES = [
  /"v",\s*([A-Za-z_$][\w$]*),/, // the badge: "v" + version + " — tray player, lyrics by ISRC"
  /" Download v",\s*([A-Za-z_$][\w$]*),/, // the download button
  /"Windows · v",\s*([A-Za-z_$][\w$]*),/, // the footer
];

const SEMVER = /^\d+\.\d+\.\d+$/;

/**
 * Find the constant the page renders its version from.
 *
 * Returns { name, version, assignment }, where assignment is the regular expression that matches
 * exactly that one `name="<version>"` assignment and nothing else.
 */
export function findVersionConstant(html) {
  const names = RENDER_SITES.map((pattern) => html.match(pattern)?.[1]);
  const missing = names.filter((name) => !name).length;
  if (missing) {
    throw new Error(
      `docs/index.html no longer renders its version in all three places (${names.length - missing} of ${names.length} found). ` +
        "The constant has moved or the copy changed; update RENDER_SITES in scripts/sync-landing-version.mjs.",
    );
  }
  const [name] = names;
  const others = names.filter((other) => other !== name);
  if (others.length) {
    throw new Error(
      `docs/index.html renders its version from more than one constant: ${[...new Set(names)].join(", ")}. ` +
        "Point all three at the same one before syncing.",
    );
  }
  const assignment = new RegExp(`\\b${name}="(\\d+\\.\\d+\\.\\d+)"`);
  const match = html.match(assignment);
  if (!match) {
    throw new Error(`docs/index.html renders a constant called ${name} but never assigns a version to it.`);
  }
  return { name, version: match[1], assignment };
}

/** The same page with the version constant set to `version`. */
export function withVersion(html, version) {
  if (!SEMVER.test(version)) {
    throw new Error(`"${version}" is not a version of the form 1.2.3`);
  }
  const { name, assignment } = findVersionConstant(html);
  return html.replace(assignment, `${name}="${version}"`);
}

async function main(argv) {
  const check = argv.includes("--check");
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const pagePath = join(root, "docs/index.html");
  const page = await readFile(pagePath, "utf8");
  const { version } = findVersionConstant(page);

  if (version === pkg.version) {
    console.log(`docs/index.html already says ${version}, which is package.json's version.`);
    return 0;
  }
  if (check) {
    console.error(
      `docs/index.html says ${version}; package.json says ${pkg.version}. ` +
        "Run node scripts/sync-landing-version.mjs to take the page's version from package.json.",
    );
    return 1;
  }
  await writeFile(pagePath, withVersion(page, pkg.version));
  console.log(`docs/index.html: ${version} -> ${pkg.version}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
