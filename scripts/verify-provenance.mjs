// Checks a downloaded installer artifact against the source a release tag points at.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function verifyProvenance(dir, { commit, tree, version }) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8").replace(/^\uFEFF/, ""));
  const fail = (reason) => {
    throw new Error(`Provenance check failed: ${reason}`);
  };
  if (manifest.source_commit !== commit) fail(`artifact was built from ${manifest.source_commit}, not ${commit}`);
  if (manifest.source_tree !== tree) fail(`artifact tree ${manifest.source_tree} is not the tagged tree ${tree}`);

  const files = [manifest.files ?? []].flat();
  const present = readdirSync(dir).filter((name) => name !== "manifest.json");
  for (const name of present) {

    if (!files.some((entry) => entry.file === name)) fail(`${name} is not listed in the manifest`);
  }
  for (const { file, bytes, sha256 } of files) {
    if (!present.includes(file)) fail(`${file} is missing from the artifact`);
    const data = readFileSync(join(dir, file));
    if (data.length !== bytes) fail(`${file} has the wrong size`);
    if (createHash("sha256").update(data).digest("hex") !== sha256) fail(`${file} has the wrong SHA-256`);
    if (!file.includes(`_${version}_`)) fail(`${file} is not version ${version}`);
  }
  const setup = files.find((entry) => entry.file.endsWith("-setup.exe"));
  if (!setup) fail("there is no NSIS installer");
  return setup.file;
}

if (process.argv[1]?.endsWith("verify-provenance.mjs")) {
  const [dir, commit, tree, version] = process.argv.slice(2);

  console.log(verifyProvenance(dir, { commit, tree, version }));
}
