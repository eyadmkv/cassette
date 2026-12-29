/**
 * Whether the local library is on.
 *
 * One flag, and everything that belongs to the feature reads it: Settings does not offer the
 * folder, the shelf shows no local tapes, and nothing reads or scans the folder. The code stays
 * where it is - a feature that has been deleted has to be rebuilt, and this one is coming back as
 * soon as he has heard a track play - so turning it on is this line and nothing else.
 *
 * Off is the shipped state while it is off: no greyed-out control, no empty row. A disabled button
 * invites a bug report; an absent one does not.
 */
export const LOCAL_LIBRARY_ENABLED = false;

/** Read through this rather than the constant, so a screen cannot capture a stale value. */
export function localLibraryEnabled(): boolean {
  return LOCAL_LIBRARY_ENABLED;
}
