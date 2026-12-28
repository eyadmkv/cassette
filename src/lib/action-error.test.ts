import { describe, expect, it } from "vitest";
import { actionErrorMessage } from "./action-error";

describe("what a failed action says", () => {
  it("keeps an Error's own sentence", () => {
    expect(actionErrorMessage(new Error("Spotify refused the key."))).toBe("Spotify refused the key.");
  });

  it("keeps a native command's sentence, which arrives as a string and not an Error", () => {
    // Tauri rejects a failed command with the Rust error string, so this is the
    // shape the allow-list refusal actually has.
    expect(actionErrorMessage("Cassette will not open that address.")).toBe(
      "Cassette will not open that address.",
    );
  });

  it("keeps the sentence of a rejection that carries a message field", () => {
    expect(actionErrorMessage({ message: "The device is busy." })).toBe("The device is busy.");
  });

  it("falls back when there is nothing to say", () => {
    expect(actionErrorMessage(new Error(""))).toBe("That did not work. Try again.");
    expect(actionErrorMessage("   ")).toBe("That did not work. Try again.");
    expect(actionErrorMessage({ message: 42 })).toBe("That did not work. Try again.");
    expect(actionErrorMessage(null)).toBe("That did not work. Try again.");
    expect(actionErrorMessage(undefined)).toBe("That did not work. Try again.");
  });

  it("takes a caller's own fallback", () => {
    expect(actionErrorMessage(undefined, "Nothing happened.")).toBe("Nothing happened.");
  });
});
