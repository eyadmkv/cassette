import "./like.css";

/**
 * The heart on a song.
 *
 * It is a control, so it is sized and spaced like one rather than floated as a
 * badge: an outline heart when the song is not saved, a filled one in the accent
 * colour when it is, and a hover and a press so it answers the hand.
 *
 * It also has to be honest about what it cannot do. Saving needs Spotify's
 * `user-library-modify` permission, which is asked for at sign-in; a grant that
 * predates it does not have it. In that case the heart must not fail, and it must
 * not claim the song is unsaved either - it shows what it knows, says why it
 * cannot change it, and sends nothing.
 */

export type HeartState = "saved" | "unsaved" | "saved-readonly" | "unknown";

/**
 * What the heart can honestly show. `saved` is null when the screen does not know
 * the song's saved state; `canModify` is false when the grant cannot change it.
 */
export function heartState(saved: boolean | null, canModify: boolean): HeartState {
  if (saved === null) return "unknown";
  if (saved) return canModify ? "saved" : "saved-readonly";
  // Without the permission a song that is not saved is not something this button
  // is in a position to say: it cannot save it, so it must not call it unsaved.
  return canModify ? "unsaved" : "unknown";
}

const HEART = "M12 20.7 4.3 13a4.9 4.9 0 0 1 6.9-6.9l.8.8.8-.8A4.9 4.9 0 1 1 19.7 13Z";

export function LikeButton({
  title,
  saved,
  canModify,
  onToggle,
}: {
  /** The song's name, for the accessible label. */
  title: string;
  saved: boolean | null;
  canModify: boolean;
  onToggle: (next: boolean) => void;
}) {
  const state = heartState(saved, canModify);
  const readOnly = state === "saved-readonly" || state === "unknown";
  const label =
    state === "saved"
      ? `Remove ${title} from Liked songs`
      : state === "unsaved"
        ? `Save ${title} to Liked songs`
        : state === "saved-readonly"
          ? `Saved to Liked songs. Reconnect to Spotify in Settings to change this.`
          : `Liked state unknown. Reconnect to Spotify in Settings to turn saving on.`;
  return (
    <button
      type="button"
      className={`like-button is-${state}`}
      aria-label={label}
      aria-pressed={readOnly ? undefined : state === "saved" ? "true" : "false"}
      disabled={readOnly}
      title={readOnly ? label : undefined}
      onClick={() => onToggle(state !== "saved")}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path className="like-heart" d={HEART} strokeLinejoin="round" />
      </svg>
    </button>
  );
}
