import { CLOSE_ENOUGH_MS, DIFFERENT_VERSION_MS, type LyricsRecommendation, type LyricsSourceChoice } from "./lib/lyrics/sources";

/**
 * What the app makes of the sources, in the panel rather than in a comment.
 *
 * The tolerance is stated, not just used: a person looking at "another version" deserves to know
 * that it is a length judgement and where the lines are drawn, so they can disagree with it.
 */
export function LyricsVerdict({
  recommendation, choice,
}: {
  recommendation: LyricsRecommendation;
  choice: LyricsSourceChoice;
}) {
  const close = Math.round(CLOSE_ENOUGH_MS / 1000);
  const loose = Math.round(DIFFERENT_VERSION_MS / 1000);
  const best = recommendation.best;

  return (
    <div className="lyrics-verdict">
      <p role="status">{recommendation.summary}</p>
      {recommendation.ranked.length > 1 ? (
        <ul>
          {recommendation.ranked.map((entry) => (
            <li key={entry.provider}>
              <strong>{entry.source}</strong> — {entry.reason}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="fine">
        Length is how it tells one recording from another: within {close} seconds of this track is
        the same take, within {loose} seconds is probably another take, past that it is a different
        version.
      </p>
      {best && recommendation.ranked[1] && recommendation.ranked[1].score === best.score
        ? null
        : best && choice !== "auto" && best.provider !== choice ? (
        <p className="fine">
          You have {choice} chosen. For this track {best.source} has the better sheet.
        </p>
      ) : null}
    </div>
  );
}
