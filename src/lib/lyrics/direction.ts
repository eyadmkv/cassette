/**
 * Which way a lyric line reads.
 *
 * `dir="auto"` decides from the first strong character, which is wrong for the lines an Arabic
 * library is full of: a line that opens with a number, a bracket, an ad-lib or a Latin artist name
 * resolves left to right and the Arabic after it lays out backwards. So the decision is made from
 * the whole line - the strong right-to-left letters against the strong left-to-right ones - and
 * only a line with no letters at all is left to the browser.
 *
 * A mostly Latin line stays left to right, which is what a translated line under an Arabic lead
 * has to do: the direction is decided per line, never inherited.
 */
export type LineDirection = "rtl" | "ltr" | null;

/** Hebrew, Arabic, Syriac, Thaana, NKo and the Arabic presentation forms. */
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
/** Latin, Greek and Cyrillic: the letters that read left to right in this app. */
const LEFT_TO_RIGHT = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/u;

export function lineDirection(text: string): LineDirection {
  let rightToLeft = 0;
  let leftToRight = 0;
  for (const character of text) {
    if (RIGHT_TO_LEFT.test(character)) rightToLeft += 1;
    else if (LEFT_TO_RIGHT.test(character)) leftToRight += 1;
  }
  if (!rightToLeft && !leftToRight) return null;
  // A tie is decided towards right to left: a line that is half Arabic is a line somebody wrote
  // in Arabic, and the alternative lays its Arabic out backwards.
  return rightToLeft >= leftToRight ? "rtl" : "ltr";
}
