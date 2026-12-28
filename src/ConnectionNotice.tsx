import { connectionNotice } from "./lib/connection-notice";
import "./connection-notice.css";

/**
 * One screen-level notice for a Spotify refusal caused by the connection.
 *
 * It is deliberately not a second Settings: it says what happened, points at Settings and opens
 * it. No Client ID, no steps, no Connect key of its own, because a notice that can fix the
 * connection becomes the panel and then the two drift apart.
 */
export function ConnectionNotice({
  message,
  onOpenSettings,
}: {
  /** The provider's own words, or nothing at all. */
  message?: string | null;
  onOpenSettings: () => void;
}) {
  const notice = connectionNotice(message);
  return (
    <div className="connection-notice" role="alert">
      <p className="connection-notice-heading">{notice.heading}</p>
      <p className="connection-notice-detail">{notice.detail}</p>
      <button className="key" onClick={onOpenSettings}>
        Open Settings
      </button>
    </div>
  );
}
