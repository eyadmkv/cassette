/**
 * The text to show when an action the listener pressed fails.
 *
 * A native command rejects with a plain string rather than an Error, so a refusal
 * that has a perfectly good sentence of its own would otherwise reach the screen
 * as the generic line and tell them nothing.
 */
export function actionErrorMessage(
  error: unknown,
  fallback = "That did not work. Try again.",
): string {
  if (error instanceof Error) return error.message.trim() || fallback;
  if (typeof error === "string") return error.trim() || fallback;
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  return fallback;
}
