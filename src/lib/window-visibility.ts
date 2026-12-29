/**
 * A window that is not on screen should not be painting.
 *
 * WebView2 keeps the renderer alive while the window is minimised, so every running animation,
 * every frame callback and every one second tick goes on costing CPU and GPU for a picture
 * nobody can see. The rule lives here, in one place, so the engine, the lyrics panel and the
 * stylesheet all answer the same question the same way.
 */

/** The document attribute the stylesheet watches, spelled the way CSS sees it. */
export const WINDOW_HIDDEN_ATTRIBUTE = "data-window-hidden";

/** Mark a document root so the stylesheet can pause every animation while the window is away. */
export function markWindowHidden(
  dataset: { [key: string]: string | undefined },
  hidden: boolean,
): void {
  // `dataset.windowHidden` is `data-window-hidden`, which is what the stylesheet selects on.
  dataset.windowHidden = hidden ? "true" : "false";
}

/** Whether the window is hidden right now. Safe where there is no document at all. */
export function windowIsHidden(): boolean {
  return typeof document !== "undefined" && document.hidden === true;
}

/**
 * Call `onChange` on every visibility change, and return the unsubscribe.
 *
 * It does not call back straight away: every caller already asks `windowIsHidden()` for its
 * starting answer, so an immediate call would only repeat it.
 */
export function watchWindowVisibility(onChange: (hidden: boolean) => void): () => void {
  if (typeof document === "undefined") return () => undefined;
  const listener = () => onChange(windowIsHidden());
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
