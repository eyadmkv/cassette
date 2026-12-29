import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { heartState, LikeButton } from "./LikeButton";

const render = (saved: boolean | null, canModify: boolean) =>
  renderToStaticMarkup(
    createElement(LikeButton, {
      title: "Ya Waladi (Gene)",
      saved,
      canModify,
      onToggle: () => undefined,
    }),
  );

describe("what the heart can honestly show", () => {
  it("is filled and pressable when the song is saved and the grant can change it", () => {
    expect(heartState(true, true)).toBe("saved");
  });

  it("is an outline and pressable when the song is not saved and the grant can change it", () => {
    expect(heartState(false, true)).toBe("unsaved");
  });

  it("stays filled but unpressable when the song is saved and the grant cannot change it", () => {
    expect(heartState(true, false)).toBe("saved-readonly");
  });

  it("never calls a song unsaved when the grant cannot save it", () => {
    // The permission is missing, so this button cannot save. Saying "not saved"
    // would be a claim about the library that it is in no position to make.
    expect(heartState(false, false)).toBe("unknown");
  });

  it("does not guess when the screen does not know the saved state", () => {
    expect(heartState(null, true)).toBe("unknown");
    expect(heartState(null, false)).toBe("unknown");
  });
});

describe("the heart as markup", () => {
  it("presses to remove a saved song", () => {
    const markup = render(true, true);
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Remove Ya Waladi (Gene) from Liked songs");
    expect(markup).not.toContain("disabled");
  });

  it("presses to save a song that is not saved", () => {
    const markup = render(false, true);
    expect(markup).toContain('aria-pressed="false"');
    expect(markup).toContain("Save Ya Waladi (Gene) to Liked songs");
    expect(markup).not.toContain("disabled");
  });

  it("shows a saved song as saved, disabled, and says how to change it", () => {
    const markup = render(true, false);
    expect(markup).toContain("disabled");
    expect(markup).toContain("Reconnect to Spotify in Settings");
    // A disabled control must not claim a pressed state it cannot act on.
    expect(markup).not.toContain("aria-pressed");
  });

  it("says it does not know, rather than showing an empty heart, without the permission", () => {
    const markup = render(false, false);
    expect(markup).toContain("disabled");
    expect(markup).toContain("Liked state unknown");
    expect(markup).not.toContain("Save Ya Waladi (Gene) to Liked songs");
    expect(markup).not.toContain("aria-pressed");
    expect(markup).toContain("is-unknown");
  });

  it("is a control, not a badge: a button with a label and a drawn heart", () => {
    const markup = render(true, true);
    expect(markup).toContain("<button");
    expect(markup).toContain('type="button"');
    expect(markup).toContain("like-button");
    expect(markup).toContain("<svg");
    expect(markup).toContain("aria-hidden=\"true\"");
  });
});
