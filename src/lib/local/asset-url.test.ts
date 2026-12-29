/**
 * What the player hands the webview, against what the build permits it to load.
 *
 * A local file reaches the audio element as a URL, and on Windows that URL is
 * `http://asset.localhost/<encoded path>` (Tauri's own `convert_file_src` test asserts the shape).
 * Three separate pieces of the build have to agree before that URL loads: the `protocol-asset`
 * Cargo feature, an `assetProtocol` block with the folder in scope, and the CSP directive for the
 * kind of thing being loaded.
 *
 * All three were missing at once, and nothing noticed: the shelf showed tapes, the harness showed
 * the shelf, and every file would have failed to play with a message that blamed the file. So this
 * does not assert that the strings are present in a file - that is the trap. It builds the URL the
 * way the app builds it, then asks the configuration whether that URL is allowed.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const config = JSON.parse(read("../../../src-tauri/tauri.conf.json")) as {
  app: { security: { csp: string; assetProtocol?: { enable?: boolean; scope?: unknown[] } } };
};
const cargo = read("../../../src-tauri/Cargo.toml");
const library = read("./library.ts");
const app = read("../../App.tsx");

/** The URL Tauri's convertFileSrc produces on Windows, built the way Tauri builds it. */
function assetUrl(path: string): string {
  return `http://asset.localhost/${encodeURIComponent(path)}`;
}

/** A CSP as directive -> sources, the way a browser reads it. */
function directives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/).filter(Boolean);
    if (name) map.set(name.toLowerCase(), sources);
  }
  return map;
}

/** Whether one source expression covers this URL. Wildcards and scheme-only sources included. */
function sourceCovers(source: string, url: URL): boolean {
  if (source === "*") return true;
  // A scheme-only source such as `asset:` or `blob:` names a scheme and nothing else.
  if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) return source.slice(0, -1).toLowerCase() === url.protocol.slice(0, -1);
  // `*.example.com` covers the host itself and any subdomain.
  const host = source.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/$/, "");
  if (host.startsWith("*.")) {
    const base = host.slice(2);
    return url.hostname === base || url.hostname.endsWith(`.${base}`);
  }
  // Otherwise it has to name this origin.
  return host === url.host || host === url.origin || host === url.hostname;
}

/** Whether the directive allows the URL, falling back to default-src the way a browser does. */
function permits(map: Map<string, string[]>, directive: string, url: string): boolean {
  const target = new URL(url);
  const sources = map.get(directive) ?? map.get("default-src") ?? [];
  return sources.some((source) => sourceCovers(source, target));
}

describe("the asset protocol the player depends on", () => {
  const csp = directives(config.app.security.csp);
  // A path of his own: Arabic, a space, and a Windows drive. If the URL survives this it survives
  // anything he has on disk.
  const url = assetUrl("C:\\Users\\Eyad\\Music\\أغاني\\01 - أول مرة.mp3");

  it("is the URL shape the player actually hands the element", () => {
    // Tied to the app rather than to a copy: the engine is given a url function, and that function
    // is convertFileSrc for a path on disk.
    expect(library).toMatch(/convertFileSrc/);
    expect(library).toMatch(/export function fileUrl/);
    expect(app).toMatch(/url: fileUrl/);
    // And the shape is Tauri's, percent-encoded: spaces and Arabic survive the trip.
    expect(url.startsWith("http://asset.localhost/")).toBe(true);
    expect(url).not.toContain(" ");
    expect(encodeURIComponent("C:\\Users\\Eyad\\Music\\أغاني\\01 - أول مرة.mp3")).toContain("%D8%A3");
  });

  it("is switched on in the build", () => {
    expect(cargo).toMatch(/features\s*=\s*\[[^\]]*"protocol-asset"[^\]]*\]/);
    expect(config.app.security.assetProtocol?.enable).toBe(true);
    // The scope is not left open in the file: it starts empty and the folder is allowed at runtime,
    // which is why `allow_folder` exists.
    expect(config.app.security.assetProtocol?.scope).toEqual([]);
  });

  it("permits that URL as media, which is what a file is", () => {
    expect(permits(csp, "media-src", url), `media-src refuses ${url}`).toBe(true);
  });

  it("permits that URL as an image, which is what a cover is", () => {
    expect(permits(csp, "img-src", url), `img-src refuses ${url}`).toBe(true);
  });

  it("still refuses everything it refused before", () => {
    // The point of a CSP is what it stops. If this ever passes for an unrelated host, the directive
    // has been widened to nothing and the assertions above stop meaning anything.
    expect(permits(csp, "media-src", "https://example.invalid/song.mp3")).toBe(false);
    expect(permits(csp, "img-src", "https://example.invalid/cover.jpg")).toBe(false);
    expect(permits(csp, "script-src", "https://example.invalid/app.js")).toBe(false);
    expect(csp.get("default-src")).not.toContain("*");
  });
});
