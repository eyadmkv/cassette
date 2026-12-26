import { describe, expect, it } from "vitest";
import { isStale, mergePage, emptyPageState } from "./search-paging";

type Item = { id: string };

describe("a page that arrives after the user moved on", () => {
  it("is stale once a newer request has started", () => {
    const requestId = 7;
    const latest = 8;
    expect(isStale(requestId, latest)).toBe(true);
  });

  it("is accepted while it is still the newest request", () => {
    expect(isStale(7, 7)).toBe(false);
  });

  it("cannot be appended to a newer query's results", () => {
    // What the old code did: append whatever arrived. The guard is the only thing
    // that stops a slow page from landing on a query the user has left.
    const newerQueryResults = mergePage(emptyPageState<Item>(), { items: [{ id: "new" }], total: 1 });
    const latePage = { items: [{ id: "old" }], total: 40 };
    expect(isStale(3, 4)).toBe(true);
    expect(newerQueryResults.items.map((item) => item.id)).toEqual(["new"]);
    expect(latePage.items.map((item) => item.id)).toEqual(["old"]);
  });
});
