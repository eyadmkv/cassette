import { useEffect, useState } from "react";
import { forgetFolder, pickFolder, readStatus, scanFolder } from "./lib/local/client";
import type { LocalStatus, ScanReport } from "./lib/local/types";

/**
 * The folder the person's own music lives in, and what the last scan of it did.
 *
 * Three answers have to be distinguishable at a glance: nothing chosen yet, a folder that was
 * chosen and is no longer there, and a folder with music in it. The report is only ever as fresh
 * as the last scan, so this says when it was taken rather than implying it is live.
 */

/** The scanner's own list, said the way a person reads it: MP3, M4A, FLAC, OGG, OPUS and WAV. */
function formatList(formats: readonly string[]): string {
  const names = formats.map((format) => format.toUpperCase());
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function LocalFolder() {
  const [status, setStatus] = useState<LocalStatus | null>(null);
  const [report, setReport] = useState<ScanReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let live = true;
    void readStatus()
      .then((held) => {
        if (!live) return;
        setStatus(held);
        // A report from an earlier session is still the truth about that folder, and the skipped
        // list is the reason it was stored at all.
        if (held.report) setReport(held.report);
      })
      .catch(() => {
        if (live) setStatus({ folder: null, present: false, tracks: 0, albums: 0, formats: [] });
      });
    return () => {
      live = false;
    };
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailure("");
    try {
      await work();
    } catch (error: unknown) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = () =>
    run(async () => {
      const picked = await pickFolder();
      if (!picked) return;
      const scanned = await scanFolder();
      setReport(scanned);
      setStatus(await readStatus());
    });

  const again = () =>
    run(async () => {
      const scanned = await scanFolder();
      setReport(scanned);
      setStatus(await readStatus());
    });

  const forget = () =>
    run(async () => {
      await forgetFolder();
      setReport(null);
      setConfirming(false);
      setStatus(await readStatus());
    });

  const folder = status?.folder ?? null;
  const age = status?.scannedAt
    ? new Date(status.scannedAt * 1000).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;
  const missing = Boolean(folder) && status !== null && !status.present;
  const skipped = report?.unreadable ?? [];
  // What this scan put in the index: files added plus files it already knew were good. The
  // skipped ones are counted separately, so the two always add up to what the scan saw.
  const added = report ? report.added + report.reused : 0;
  const seen = report ? added + skipped.length : 0;

  return (
    <div className="panel local-folder">
      <h2>Your music</h2>
      <p>
        Point Cassette at a folder of your own files and they stand on the shelf beside the Spotify
        albums, as tapes. Nothing is uploaded and nothing is renamed: Cassette reads the tags, takes
        the artwork out of the files, and keeps an index on this computer.
      </p>

      {!folder && !busy && (
        <p className="fine">No folder yet.</p>
      )}

      {folder && (
        <p className="fine" dir="auto">
          {missing ? (
            <>That folder is not there any more: <code>{folder}</code></>
          ) : (
            <>
              <code>{folder}</code>
              {status && !report
                ? ` · ${status.tracks} ${status.tracks === 1 ? "file" : "files"}, ${status.albums} ${
                    status.albums === 1 ? "album" : "albums"
                  }`
                : ""}
            </>
          )}
        </p>
      )}

      {report && (
        <div className="record-state" role="status">
          {added === 0 && report.unreadable.length === 0 && (
            <>
              <h3>That folder has no music in it.</h3>
              <p>
                Cassette found no files it can read in <code dir="auto">{report.folder}</code>. It
                reads {formatList(status?.formats ?? [])}.
              </p>
            </>
          )}
          {added === 0 && report.unreadable.length > 0 && (
            <>
              <h3>
                Cassette found {seen} {seen === 1 ? "file" : "files"} and could not read one of them.
              </h3>
              <p>
                They may be protected, damaged, or in a format Cassette does not read. Nothing from
                this folder is on the shelf.
              </p>
            </>
          )}
          {added > 0 && report.unreadable.length > 0 && (
            <>
              <h3>
                Cassette added {added} of {seen} files.
              </h3>
              <p>
                {skipped.length} {skipped.length === 1 ? "was" : "were"} skipped. They are listed
                under this folder below.
              </p>
            </>
          )}
          {age && <p className="fine">Last scanned {age}.</p>}
          {added > 0 && report.unreadable.length === 0 && (
            <p className="fine">
              Cassette added {added} {added === 1 ? "file" : "files"} from{" "}
              <span dir="auto">{report.folder}</span>.
            </p>
          )}
        </div>
      )}

      {skipped.length > 0 && (
        <div className="local-skips">
          <p className="fine">
            {skipped.length > 50
              ? `The first 50 of ${skipped.length} skipped files:`
              : "Skipped files:"}
          </p>
          <ul>
            {skipped.slice(0, 50).map((entry) => (
              <li key={entry.path}>
                <code dir="auto">{entry.path}</code> · {entry.message}
              </li>
            ))}
          </ul>
          {skipped.length > 50 && <p className="fine">…and {skipped.length - 50} more.</p>}
        </div>
      )}

      {failure && (
        <p className="fine" role="alert">
          {failure}
        </p>
      )}

      <div className="row">
        <button className="key primary" disabled={busy} onClick={() => void choose()}>
          {busy ? "Reading…" : folder ? "Choose another folder" : "Choose a folder"}
        </button>
        {folder && (
          <button className="key" disabled={busy} onClick={() => void again()}>
            Scan again
          </button>
        )}
        {folder && !confirming && (
          <button className="key" disabled={busy} onClick={() => setConfirming(true)}>
            Forget this folder
          </button>
        )}
      </div>

      {confirming && (
        <div className="confirm" role="alertdialog" aria-label="Confirm forgetting the folder">
          <p>
            Cassette forgets the folder, the index and the cached covers. Your files are not touched.
          </p>
          <div className="row">
            <button className="key primary" onClick={() => void forget()}>
              Forget it
            </button>
            <button className="key" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
