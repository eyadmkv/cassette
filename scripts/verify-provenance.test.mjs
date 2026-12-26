import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyProvenance } from "./verify-provenance.mjs";

const wanted = { commit: "abc", tree: "def", version: "1.0.0" };
const name = "Cassette_1.0.0_x64-setup.exe";

function artifact(patch = {}, content = "installer") {
  const dir = mkdtempSync(join(tmpdir(), "prov-"));
  const sha256 = createHash("sha256").update("installer").digest("hex");
  writeFileSync(join(dir, name), content);
  writeFileSync(
    join(dir, "manifest.json"),

    JSON.stringify({ source_commit: "abc", source_tree: "def", files: { file: name, bytes: 9, sha256 }, ...patch }),
  );
  return dir;
}

describe("release provenance", () => {
  it("accepts the artifact built from the tagged source", () => {
    expect(verifyProvenance(artifact(), wanted)).toBe(name);
  });

  it("rejects another commit, another tree, changed bytes and extra files", () => {
    expect(() => verifyProvenance(artifact({ source_commit: "zzz" }), wanted)).toThrow(/built from/);
    expect(() => verifyProvenance(artifact({ source_tree: "zzz" }), wanted)).toThrow(/tagged tree/);
    expect(() => verifyProvenance(artifact({}, "Installer"), wanted)).toThrow(/SHA-256/);
    const extra = artifact();
    writeFileSync(join(extra, "other.exe"), "x");

    expect(() => verifyProvenance(extra, wanted)).toThrow(/not listed/);
  });
});
