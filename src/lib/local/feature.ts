/**
 * Whether the local library is on.
 *
 * One flag, and everything that belongs to the feature reads it: Settings does not offer the
 * folder, the shelf shows no local tapes, and nothing reads or scans the folder. The code stays
 * where it is - a feature that has been deleted has to be rebuilt, and this one is coming back as
 * soon as he has heard a track play - so turning it on is this line and nothing else.
 *
 * On is the shipped state from 0.14.0. While it was off, off was the shipped state and the rule was
 * that there is no greyed-out control and no empty row: a disabled button invites a bug report, an
 * absent one does not. Both halves are the same rule read in the other direction, and the flag is
 * what the two builds disagree about, not what the screens do.
 */
/** The build's answer. The app's own build leaves it undefined, which is off; the screenshot
    harness defines it true, because a still of a feature nobody can reach is not evidence about
    the build that ships. */
declare const __LOCAL_LIBRARY__: boolean | undefined;

export const LOCAL_LIBRARY_ENABLED = typeof __LOCAL_LIBRARY__ === "undefined" ? false : __LOCAL_LIBRARY__;

/** Read through this rather than the constant, so a screen cannot capture a stale value. */
export function localLibraryEnabled(): boolean {
  return LOCAL_LIBRARY_ENABLED;
}
