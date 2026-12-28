import { describe, expect, it } from "vitest";
import { CONNECTION_FALLBACK, connectionNotice } from "./connection-notice";

describe("connectionNotice", () => {
  it("uses the provider's own words when it sent some", () => {
    const notice = connectionNotice("Premium is required for playback control.");
    expect(notice.detail).toBe("Premium is required for playback control.");
  });

  it("does the whole job when the provider sent nothing", () => {
    for (const nothing of [undefined, null, "", "   "]) {
      const notice = connectionNotice(nothing);
      expect(notice.detail).toBe(CONNECTION_FALLBACK);
      expect(notice.detail).toContain("Settings");
    }
  });

  it("never claims the account is disconnected, because a lapsed Premium looks the same", () => {
    const notice = connectionNotice();
    expect(notice.heading).not.toContain("not connected");
    expect(notice.heading.toLowerCase()).not.toContain("sign in");
  });
});
