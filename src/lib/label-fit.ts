/**
 * How big the label's title can be.
 *
 * The label has a fixed window and nothing on it is allowed to be clipped, so a long
 * title is set smaller rather than cut off. The steps are chosen so that the worst case
 * (three lines of title plus two of artist) still fits the space between the small print
 * and the stripe.
 */
export const LABEL_TITLE_SIZES = [21, 18, 16] as const;

export function titleFontSize(title: string): number {
  if (title.length <= 34) return LABEL_TITLE_SIZES[0];
  if (title.length <= 60) return LABEL_TITLE_SIZES[1];
  return LABEL_TITLE_SIZES[2];
}
