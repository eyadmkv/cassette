import { describe, expect, it } from "vitest";
import { createPageRequestGate, emptyPageState, mergePage, pageRequestKey } from "./search-paging";

type Item = { id: string; name: string };

const item = (id: string): Item => ({ id, name: `item ${id}` });
const page = (ids: string[], total: number) => ({ items: ids.map(item), total });

/**
 * What the previous implementation did: append whatever came back. It is kept
 * here so the test can show the behaviour it had, rather than asserting only that
 * the new code is different.
 */
const naiveAppend = (state: Item[], incoming: Item[]): Item[] => [...state, ...incoming];

describe("merging a page of results", () => {
  it("drops an item that arrives twice when the ordering shifts between requests", () => {
    // Page 1 ends with "c"; by the time page 2 is requested, "b" has moved down
    // and is delivered again. The old append kept both copies.
    const first = page(["a", "b", "c"], 9);
    const second = page(["c", "d", "e"], 9);

    const naive = naiveAppend(naiveAppend([], first.items), second.items);
    expect(naive.filter((entry) => entry.id === "c")).toHaveLength(2);

    const merged = mergePage(mergePage(emptyPageState<Item>(), first), second);
    expect(merged.items.map((entry) => entry.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(merged.items.filter((entry) => entry.id === "c")).toHaveLength(1);
  });

  it("keeps the first copy and its order", () => {
    const merged = mergePage(mergePage(emptyPageState<Item>(), page(["x", "y"], 4)), page(["y", "z"], 4));
    expect(merged.items.map((entry) => entry.id)).toEqual(["x", "y", "z"]);
  });

  it("carries the total from the newest page", () => {
    const merged = mergePage(mergePage(emptyPageState<Item>(), page(["a"], 30)), page(["b"], 31));
    expect(merged.total).toBe(31);
  });
});


describe("duplicate page request protection", () => {
  it("rejects a second in-flight request for the same query, type and offset", () => {
    const gate = createPageRequestGate();
    const key = pageRequestKey("night drive", "tracks", 10);

    expect(gate.acquire(key)).toBe(true);
    expect(gate.acquire(key)).toBe(false);
    gate.release(key);
    expect(gate.acquire(key)).toBe(true);
  });

  it("allows independent pages and queries to load concurrently", () => {
    const gate = createPageRequestGate();

    expect(gate.acquire(pageRequestKey("night drive", "tracks", 10))).toBe(true);
    expect(gate.acquire(pageRequestKey("night drive", "tracks", 20))).toBe(true);
    expect(gate.acquire(pageRequestKey("night drive", "albums", 10))).toBe(true);
    expect(gate.acquire(pageRequestKey("daylight", "tracks", 10))).toBe(true);
  });

  it("marks a shrinking Spotify total as the end of the result list", () => {
    const loaded = mergePage(emptyPageState<Item>(), { items: ["a", "b", "c"].map(item), total: 20 });
    const final = mergePage(loaded, { items: ["d"].map(item), total: 3 });

    expect(final.items.map((entry) => entry.id)).toEqual(["a", "b", "c", "d"]);
    expect(final.done).toBe(true);
  });
});
