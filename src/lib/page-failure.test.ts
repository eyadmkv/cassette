import { describe, expect, it } from "vitest";
import { pageFailure } from "./page-failure";
import { SpotifyApiError } from "./spotify/api";

describe("pageFailure", () => {
  it("keeps the sentence a person needs when the connection is the reason", () => {
    const failure = pageFailure(new SpotifyApiError("The access token expired.", "auth"));
    expect(failure).toEqual({ message: "The access token expired.", connection: true });
  });

  it("treats a Premium refusal the same way, because the same screen answers it", () => {
    expect(pageFailure(new SpotifyApiError("Premium is required.", "premium")).connection).toBe(true);
  });

  it("does not dress an unrelated failure as a connection problem", () => {
    const failure = pageFailure(new SpotifyApiError("Spotify sent a list Cassette could not read.", "unknown"));
    expect(failure.connection).toBe(false);
    expect(failure.message).toBe("Spotify sent a list Cassette could not read.");
  });

  it("still has something to say when the error carries no message", () => {
    expect(pageFailure(new Error(""), "Could not load this list.")).toEqual({
      message: "Could not load this list.",
      connection: false,
    });
    expect(pageFailure(undefined).message).toBe("Could not load this collection.");
  });
});
