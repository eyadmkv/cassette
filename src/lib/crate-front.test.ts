import { describe, expect, it } from "vitest";
import { clearCrateFront, isCrateOrder, readCrateFront, writeCrateFront } from "./crate-front";

/** A storage that holds strings, so nothing here needs a browser. */
function storage(initial: Record<string, string> = {}): Storage {
  const held = new Map(Object.entries(initial));
  return {
    get length() {
      return held.size;
    },
    clear: () => held.clear(),
    getItem: (key: string) => held.get(key) ?? null,
    key: (index: number) => [...held.keys()][index] ?? null,
    removeItem: (key: string) => void held.delete(key),
    setItem: (key: string, value: string) => void held.set(key, value),
  };
}

describe("the crate's remembered front", () => {
  it("comes back as it was written", () => {
    const held = storage();
    writeCrateFront({ order: "artist", key: "artist-7" }, held);
    expect(readCrateFront(held)).toEqual({ order: "artist", key: "artist-7" });
  });

  it("keeps the order it was filed in", () => {
    const held = storage();
    writeCrateFront({ order: "records", key: "album-3" }, held);
    expect(readCrateFront(held)?.order).toBe("records");
  });

  it("reads nothing from an entry it cannot trust", () => {
    for (const raw of ["not json", "null", "[]", '{"order":"artist"}', '{"order":"sideways","key":"x"}', '{"order":"artist","key":""}']) {
      expect(readCrateFront(storage({ "cassette.crate.front": raw })), raw).toBeNull();
    }
  });

  it("writes nothing when the front makes no sense", () => {
    const held = storage();
    writeCrateFront({ order: "sideways" as never, key: "artist-1" }, held);
    writeCrateFront({ order: "artist", key: "" }, held);
    expect(held.length).toBe(0);
  });

  it("forgets on request", () => {
    const held = storage();
    writeCrateFront({ order: "artist", key: "artist-1" }, held);
    clearCrateFront(held);
    expect(readCrateFront(held)).toBeNull();
  });

  it("survives storage being unavailable", () => {
    const broken = storage();
    broken.setItem = () => {
      throw new Error("blocked");
    };
    expect(() => writeCrateFront({ order: "artist", key: "artist-1" }, broken)).not.toThrow();
    expect(readCrateFront(broken)).toBeNull();
  });

  it("knows the two orders it files in", () => {
    expect(isCrateOrder("artist")).toBe(true);
    expect(isCrateOrder("records")).toBe(true);
    expect(isCrateOrder("album")).toBe(false);
  });
});
