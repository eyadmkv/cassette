import { describe, expect, it } from "vitest";
import { emptyPageState, mergePage } from "./search-paging";

type Item = { id: string };

const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));

describe("the end of the results", () => {
  it("stops after a page that brings nothing new", () => {
    // The offset is derived from how many items are held, so an empty page never
    // moves it. Without this, Load more would ask for the same position forever.
    const before = mergePage(emptyPageState<Item>(), { items: items("a", "b"), total: 50 });
    expect(before.done).toBe(false);

    const afterEmpty = mergePage(before, { items: [], total: 50 });
    expect(afterEmpty.done).toBe(true);
    expect(afterEmpty.items.map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("stops when a page of only repeats arrives", () => {
    const before = mergePage(emptyPageState<Item>(), { items: items("a", "b"), total: 50 });
    const repeats = mergePage(before, { items: items("a", "b"), total: 50 });
    expect(repeats.done).toBe(true);
    expect(repeats.items).toHaveLength(2);
  });

  it("stops when everything has been loaded", () => {
    const page = mergePage(emptyPageState<Item>(), { items: items("a", "b"), total: 2 });
    expect(page.done).toBe(true);
  });

  it("keeps going while there is more to fetch", () => {
    const page = mergePage(emptyPageState<Item>(), { items: items("a", "b"), total: 12 });
    expect(page.done).toBe(false);
  });

  it("stays done once it is done", () => {
    const done = mergePage(emptyPageState<Item>(), { items: [], total: 9 });
    expect(mergePage(done, { items: items("z"), total: 9 }).done).toBe(true);
  });
});
