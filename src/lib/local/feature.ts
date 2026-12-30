/**
 * Whether the local library is on.
 *
 * One flag, and everything that belongs to the feature reads it: Settings does not offer the
 * folder, the shelf shows no local tapes, and nothing reads or scans the folder. The code stays
 * where it is - a feature that has been deleted has to be rebuilt, and this one is coming back as
 * soon as he has heard a track play - so turning it on is this line and nothing else.
 *
 * Off is the shipped state again: 0.14.0 turned it on so there would be a build that could prove a
 * file plays, and nobody has reported one that does. The rule while it is off is the one it always
 * was - no greyed-out control and no empty row, because a disabled button invites a bug report and
 * an absent one does not. The flag is what the two states disagree about, not what the screens do.
 */
/** The build's answer. The app's own build defines it false, and the screenshot harness defines it
    false too, because a still of a feature the shipped build hides is a still of a configuration
    nobody runs. A build that leaves the global absent also reads off. */
declare const __LOCAL_LIBRARY__: boolean | undefined;

export const LOCAL_LIBRARY_ENABLED = typeof __LOCAL_LIBRARY__ === "undefined" ? false : __LOCAL_LIBRARY__;

/** Read through this rather than the constant, so a screen cannot capture a stale value. */
export function localLibraryEnabled(): boolean {
  return LOCAL_LIBRARY_ENABLED;
}
