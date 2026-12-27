import { describe, expect, it } from "vitest";
import { SpotifyApiError } from "./spotify/api";
import { explain } from "./explore-notice";

describe("explain", () => {
  it("names the missing scope and sends the person to Settings", () => {
    const notice = explain(new SpotifyApiError("x", "permission", 403), "top tracks", "user-top-read");
    expect(notice.message).toContain("user-top-read");
    expect(notice).toMatchObject({ settings: true, retry: false });
  });

  it("offers a retry and keeps the reason for other failures", () => {
    const error = new SpotifyApiError("Cassette could not reach Spotify.", "network");
    const notice = explain(error, "top tracks", "user-top-read");
    expect(notice.message).toContain("could not reach Spotify");
    expect(notice).toMatchObject({ settings: false, retry: true });

  });
});
