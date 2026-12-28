import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The cover on a tape is an image, and an image is a replaced element: with width and height at
 * auto it is drawn at its own pixel size, not into the space its insets leave. A 300px cover in a
 * 90px spine was painted at 300px and clipped to its top-left corner, which on a bright cover
 * reads as a blank white square in the Now Playing header. The box has to be sized.
 */
const css = readFileSync(new URL("../shelf.css", import.meta.url), "utf8");

const rule = (selector: string): Record<string, string> => {
  const match = css.match(new RegExp(`\\${selector} \\{([^}]*)\\}`));
  if (!match) throw new Error(`no rule for ${selector}`);
  const declarations: Record<string, string> = {};
  for (const part of match[1]!.split(";")) {
    const [name, ...rest] = part.split(":");
    if (!name || !rest.length) continue;
    declarations[name.trim()] = rest.join(":").trim();
  }
  return declarations;
};

describe("the cover on a tape", () => {
  const art = rule(".tape-art");

  it("is a box the size of the space its insets leave, not the file's own size", () => {
    expect(art.width).toBeDefined();
    expect(art.width).not.toBe("auto");
    // 7px either side: the box is the tape's width less those.
    expect(art.width).toContain("100%");
    // The window is square, so the height comes from the ratio rather than from a second
    // percentage. It is still a size the rule states, not the file's own pixel height.
    expect(art["aspect-ratio"]).toBe("1");
    expect(art.height).toBe("auto");
  });

  it("fills that box with the picture instead of stretching it", () => {
    // The box is square and the cover is drawn whole inside it. The pre-square rule filled a
    // taller box with `cover`, which cropped; a square window shows the whole cover, so `contain`
    // is what makes both true at once: a sized box, and nothing cut off.
    expect(art["object-fit"]).toBe("contain");
    expect(art["aspect-ratio"]).toBe("1");
  });

  it("sits inside the tape, not beside it", () => {
    expect(art.position).toBe("absolute");
    // Written longhand because the box stops at the square: 7px above and either side, and no
    // bottom, so the label band keeps the rest of the face.
    expect(art.top).toBe("7px");
    expect(art.left).toBe("7px");
    expect(art.right).toBe("7px");
    expect(art.bottom).toBe("auto");
  });
});
