#!/usr/bin/env node
/**
 * The next version, read from the commits since the previous tag.
 *
 *   node scripts/next-version.mjs            # print the next version
 *   node scripts/next-version.mjs --check    # fail unless the checked-out tag is that version
 *   node scripts/next-version.mjs --check --tag v0.3.7
 *
 * Commit subjects carry the meaning: feat bumps the minor, fix and refactor bump the patch, and
 * docs, chore and test bump nothing. A breaking change says so with a "!" after the prefix or a
 * BREAKING CHANGE line in the body, and bumps the major. A tag whose commits change nothing but
 * documentation is refused: a version should track the app, not the paperwork.
 */
import { execFileSync } from "node:child_process";

export const BUMPS = {
  feat: "minor",
  fix: "patch",
  refactor: "patch",
  perf: "patch",
  docs: null,
  chore: null,
  test: null,
  style: null,
  build: null,
  ci: null,
};

/** Documentation, licence and repository furniture: changes here never make a release. */
const FURNITURE = [
  /\.md$/i,
  /\.txt$/i,
  /^LICENSE$/i,
  /^\.gitignore$/i,
  /^\.gitattributes$/i,
  /^\.editorconfig$/i,
  /^docs\//i,
  /^\.github\/ISSUE_TEMPLATE\//i,
];

export function isFurniture(file) {
  return FURNITURE.some((pattern) => pattern.test(file));
}

/** What one commit means for the version. */
export function classify(subject, body = "") {
  // The release's own version commit is part of the machinery, not a change to ship.
  if (/^Cassette \d+\.\d+\.\d+$/.test(subject.trim())) return { kind: null, breaking: false, neutral: true };
  const match = /^(\w+)(\([^)]*\))?(!)?:\s/.exec(subject);
  const kind = match ? match[1].toLowerCase() : null;
  const breaking = Boolean(match?.[3]) || /BREAKING[ -]CHANGE/i.test(body);
  return { kind, breaking, neutral: false };
}

/**
 * The next version from the commits since the last tag, or a reason it cannot be cut.
 * Returns { version } or { refused }.
 */
export function nextVersion(current, commits, changedFiles) {
  if (!commits.length) return { refused: "nothing has changed since the last tag" };
  if (changedFiles.length && changedFiles.every(isFurniture)) {
    return { refused: "every file changed since the last tag is documentation or repository furniture" };
  }
  let level = null;
  for (const commit of commits) {
    const { kind, breaking } = classify(commit.subject, commit.body);
    if (breaking) return { version: bump(current, "major") };
    const candidate = BUMPS[kind] ?? null;
    if (candidate === "minor") level = "minor";
    else if (candidate === "patch" && level !== "minor") level = "patch";
  }
  if (!level) return { refused: "no feat, fix or refactor commit since the last tag" };
  return { version: bump(current, level) };
}

export function bump(version, level) {
  const [major, minor, patch] = version.replace(/^v/, "").split(".").map(Number);
  if (level === "major") return `${major + 1}.0.0`;
  if (level === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function exists(rev) {
  try {
    git(["rev-parse", "--verify", "--quiet", rev]);
    return true;
  } catch {
    return false;
  }
}

function read(tag) {
  // A tag that has not been made yet is checked against HEAD, so the answer can be had
  // before the tag exists.
  const end = tag && exists(tag) ? tag : "HEAD";
  const previous = tag
    ? git(["describe", "--tags", "--abbrev=0", "--match", "v*", `${end}^`])
    : git(["describe", "--tags", "--abbrev=0", "--match", "v*"]);
  const range = `${previous}..${end}`;
  const raw = git(["log", "--no-merges", "--format=%s%x00%b%x01", range]);
  const commits = raw
    .split("\u0001")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject, ...rest] = entry.split("\u0000");
      return { subject: subject.trim(), body: rest.join("\u0000").trim() };
    });
  const changedFiles = git(["diff", "--name-only", previous, end]).split("\n").filter(Boolean);
  return { previous, commits, changedFiles };
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const tagIndex = args.indexOf("--tag");
  const tag = tagIndex >= 0 ? args[tagIndex + 1] : check ? git(["describe", "--tags", "--exact-match"]) : null;
  const { previous, commits, changedFiles } = read(tag);
  const outcome = nextVersion(previous, commits, changedFiles);

  if (outcome.refused) {
    console.error(`Refusing ${tag ?? "a release"} since ${previous}: ${outcome.refused}.`);
    process.exit(1);
  }
  if (check && tag && tag.replace(/^v/, "") !== outcome.version) {
    console.error(`Refusing ${tag}: the commits since ${previous} make ${outcome.version}.`);
    process.exit(1);
  }
  console.log(outcome.version);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
