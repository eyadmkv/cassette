import { describe, expect, it, vi } from "vitest";
import { markWindowHidden, watchWindowVisibility, windowIsHidden } from "./window-visibility";

describe("a window that is not on screen", () => {
  it("marks the document root so the stylesheet can pause every animation", () => {
    const dataset: { [key: string]: string | undefined } = {};
    markWindowHidden(dataset, true);
    expect(dataset.windowHidden).toBe("true");
    markWindowHidden(dataset, false);
    expect(dataset.windowHidden).toBe("false");
  });

  it("answers false where there is no document, rather than throwing", () => {
    // The tests run without a DOM, which is the same shape as the native preload.
    expect(typeof document).toBe("undefined");
    expect(windowIsHidden()).toBe(false);
  });

  it("has nothing to watch without a document, and its unsubscribe is safe to call", () => {
    const onChange = vi.fn();
    const stop = watchWindowVisibility(onChange);
    expect(() => stop()).not.toThrow();
    expect(onChange).not.toHaveBeenCalled();
  });
});
