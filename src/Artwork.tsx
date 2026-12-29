import { useState, type ImgHTMLAttributes, type ReactNode } from "react";

/**
 * An image that stands in for nothing when it fails.
 *
 * Every place that draws artwork used to choose its placeholder from whether a URL existed, so a
 * URL that 404s or times out took the image branch and stayed broken: a broken glyph with an empty
 * alt, on a surface the layout had already sized. Here the absent case is decided once, for both
 * reasons - no URL, or a URL that did not load - so the fallback is the one that place already
 * renders, and the box it sits in never changes size.
 */
export function Artwork({
  src,
  alt = "",
  className,
  fallback = null,
  ...rest
}: {
  /** The picture to show, if there is one. */
  src?: string;
  /** What the absent case renders: the same node this place draws when there is no URL at all. */
  fallback?: ReactNode;
} & Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "alt" | "className"> & {
    alt?: string;
    className?: string;
  }) {
  // Keyed by the URL, so an album that failed does not poison the next one that has a good cover.
  const [failed, setFailed] = useState<string | null>(null);
  // The URL that had to be fetched without CORS, so a refused cover still shows its picture.
  const [plainSrc, setPlainSrc] = useState<string | null>(null);
  if (!src || failed === src) return <>{fallback}</>;
  return (
    <img
      {...rest}
      src={src}
      alt={alt}
      className={className}
      // The same request the colour sampler makes, so the browser decodes the cover once and the
      // sampler can read back the element already on screen instead of loading its own copy.
      crossOrigin={plainSrc === src ? undefined : "anonymous"}
      onError={() => {
        // A CDN that stops sending the CORS header would otherwise take the picture down with it.
        // Retry once without it: the colours fall back to the default, the cover stays.
        if (plainSrc !== src) {
          setPlainSrc(src);
          return;
        }
        setFailed(src);
      }}
    />
  );
}
