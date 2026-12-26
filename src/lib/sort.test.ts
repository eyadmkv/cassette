import { describe, expect, it } from "vitest";
import {
  coerceSort,
  defaultSort,
  releaseRank,
  sortOptionsFor,
  sortResults,
  sortLabel,
  type Sortable,
} from "./sort";

const items: Sortable[] = [
  { name: "Beta", popularity: 40, releaseDate: "2019-05-01" },
  { name: "alpha", popularity: 90, releaseDate: "2021" },
  { name: "Gamma", releaseDate: "2020-11" },
  { name: "Delta", popularity: 40 },
];

describe("sort options", () => {
  it("offers popularity only where Spotify provides it", () => {
    expect(sortOptionsFor("tracks")).toContain("popularity");
    expect(sortOptionsFor("artists")).toContain("popularity");
    expect(sortOptionsFor("albums")).not.toContain("popularity");
    expect(sortOptionsFor("playlists")).not.toContain("popularity");
  });

  it("offers release ordering only for albums", () => {
    expect(sortOptionsFor("albums")).toContain("newest");
    expect(sortOptionsFor("tracks")).not.toContain("newest");
  });

  it("defaults to relevance and falls back when a sort does not apply", () => {
    expect(defaultSort("tracks")).toBe("relevance");
    expect(coerceSort("playlists", "newest")).toBe("relevance");
    expect(coerceSort("albums", "newest")).toBe("newest");
  });

  it("labels every option", () => {
    expect(sortLabel("name-asc")).toBe("Name A to Z");
  });
});

describe("sorting results", () => {
  it("never mutates the source array", () => {
    const source = [...items];
    sortResults(source, "name-asc");
    expect(source.map((item) => item.name)).toEqual(items.map((item) => item.name));
  });

  it("sorts names case-insensitively and numerically", () => {
    const names = ["Track 10", "Track 2", "banana", "Apple"];
    const sorted = sortResults(
      names.map((name) => ({ name })),
      "name-asc",
    ).map((item) => item.name);
    expect(sorted).toEqual(["Apple", "banana", "Track 2", "Track 10"]);
  });

  it("reverses for Z to A", () => {
    const sorted = sortResults(items, "name-desc").map((item) => item.name);
    expect(sorted[0]).toBe("Gamma");
  });

  it("keeps relevance as the order Spotify returned", () => {
    expect(sortResults(items, "relevance").map((item) => item.name)).toEqual(
      items.map((item) => item.name),
    );
  });

  it("puts missing popularity last instead of treating it as zero", () => {
    const sorted = sortResults(items, "popularity");
    expect(sorted.map((item) => item.name)).toEqual(["alpha", "Beta", "Delta", "Gamma"]);
  });

  it("puts albums with no release date last in both directions", () => {
    expect(sortResults(items, "newest").map((item) => item.name).at(-1)).toBe("Delta");
    expect(sortResults(items, "oldest").map((item) => item.name).at(-1)).toBe("Delta");
  });

  it("orders partial release dates correctly", () => {
    expect(releaseRank("2021")).toEqual([2021, 0, 0]);
    expect(releaseRank("2020-11")).toEqual([2020, 11, 0]);
    expect(releaseRank("not a date")).toBeNull();
    expect(releaseRank(undefined)).toBeNull();
    const sorted = sortResults(items, "oldest").map((item) => item.name);
    expect(sorted.slice(0, 3)).toEqual(["Beta", "Gamma", "alpha"]);
  });
});
