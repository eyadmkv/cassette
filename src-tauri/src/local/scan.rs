//! Walking a folder and turning it into an index.
//!
//! Two rules hold this together. One unreadable file never stops a scan: its error is collected
//! with its path and the walk carries on, and it is left out of the manifest so the next scan tries
//! it again. And a scan is incremental: a file whose size and modification time still match the
//! manifest is not opened at all, so a second scan of a large library reads almost nothing.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use super::pure::{self, ManifestEntry};
use super::tags;

/// One track in the local library. The id is the file's own path, which is the only thing about a
/// local file that is stable across scans and unique without a database.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTrack {
    pub id: String,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album_artist: String,
    pub album: String,
    pub album_key: String,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub year: Option<u32>,
    pub duration_ms: u64,
    /// The cached cover for this track's album, if the file carried one.
    pub artwork: Option<String>,
    /// A lyrics file beside the track. Reading it is not this job's work.
    pub lyrics: Option<String>,
    /// The fields that came from the path rather than from a tag.
    pub guessed: Vec<String>,
}

/// A file the scan could not read, with the reason, kept so the person can see which one it was.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScanError {
    pub path: String,
    pub message: String,
}

/// The index as it is stored between runs.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Index {
    pub folder: String,
    pub tracks: Vec<LocalTrack>,
}

/// What one scan did.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub folder: String,
    pub tracks: Vec<LocalTrack>,
    pub added: usize,
    pub changed: usize,
    pub removed: usize,
    /// Files whose tags were opened on this scan. A second scan of an unchanged folder reads none.
    pub read: usize,
    /// Files whose index entry was carried over without opening them.
    pub reused: usize,
    pub unreadable: Vec<ScanError>,
    /// What this scan saw, kept for the next one. Not sent over IPC: it is the scan's own bookkeeping.
    #[serde(skip)]
    pub seen: BTreeMap<String, ManifestEntry>,
}

/// Every file under `folder`, depth first. Symlinks are not followed: a link back up the tree
/// would walk forever, and a link into another drive is not this folder's library.
fn walk(folder: &Path, into: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_symlink() {
            continue;
        }
        if kind.is_dir() {
            walk(&path, into);
        } else if kind.is_file() && pure::is_audio(&path) {
            into.push(path);
        }
    }
}

/// What a scan remembers about one file: its size, and its modification time in milliseconds.
fn stamp(path: &Path) -> Option<ManifestEntry> {
    let metadata = fs::metadata(path).ok()?;
    let modified = metadata.modified().ok()?;
    let modified_ms = modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
    Some(ManifestEntry {
        size: metadata.len(),
        modified_ms,
    })
}

/// Write a cover into the cache under its album's key, and answer the path. An existing cover is
/// left alone: two tracks of one album must not fight over the same file.
fn cache_cover(artwork_dir: &Path, key: &str, cover: tags::Cover) -> Option<String> {
    let stem = pure::artwork_file_stem(key);
    for extension in ["jpg", "png", "gif", "bmp", "tiff"] {
        let existing = artwork_dir.join(format!("{stem}.{extension}"));
        if existing.is_file() {
            return Some(existing.display().to_string());
        }
    }
    fs::create_dir_all(artwork_dir).ok()?;
    let file = artwork_dir.join(format!("{stem}.{}", cover.extension));
    fs::write(&file, cover.data).ok()?;
    Some(file.display().to_string())
}

/// A folder's own cover, if it has one at its root, copied into the cache under the folder's key.
///
/// A folder tape is a mixtape the person made by leaving files in a folder, so its cover is the
/// image they left there. Only the root is read and only the names `pure::folder_cover` knows.
fn cache_folder_cover(artwork_dir: &Path, folder: &Path, root: &Path) -> Option<String> {
    let relative = folder.strip_prefix(root).ok()?;
    let key = pure::folder_artwork_key(&relative.to_string_lossy());
    let names: Vec<String> = fs::read_dir(folder)
        .ok()?
        .flatten()
        .filter(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
        })
        .filter_map(|entry| entry.file_name().to_str().map(str::to_string))
        .collect();
    let chosen = pure::folder_cover(&names)?;
    let extension = chosen.rsplit('.').next().unwrap_or("jpg").to_lowercase();
    let data = fs::read(folder.join(&chosen)).ok()?;
    cache_cover(
        artwork_dir,
        &key,
        tags::Cover {
            data,
            extension: match extension.as_str() {
                "png" => "png",
                "jpeg" => "jpeg",
                _ => "jpg",
            },
        },
    )
}

/// Scan `folder`, reusing whatever `previous` already holds for files the manifest says are
/// untouched, and carrying the artwork cache along.
pub fn scan(
    folder: &Path,
    artwork_dir: &Path,
    previous: &Index,
    manifest: &BTreeMap<String, ManifestEntry>,
) -> ScanReport {
    let mut files = Vec::new();
    walk(folder, &mut files);

    let known: BTreeMap<&str, &LocalTrack> = previous
        .tracks
        .iter()
        .map(|track| (track.path.as_str(), track))
        .collect();

    let mut seen = BTreeMap::new();
    let mut tracks: Vec<LocalTrack> = Vec::new();
    let mut unreadable = Vec::new();
    let mut read = 0usize;
    let mut reused = 0usize;

    for path in files {
        let Some(entry) = stamp(&path) else {
            unreadable.push(ScanError {
                path: path.display().to_string(),
                message: "could not read the file's details".to_string(),
            });
            continue;
        };
        let key = path.display().to_string();

        // Untouched since the last scan, and already in the index: carry the entry over.
        if manifest
            .get(&key)
            .is_some_and(|remembered| remembered.same_file(&entry))
        {
            if let Some(track) = known.get(key.as_str()) {
                seen.insert(key, entry);
                tracks.push((*track).clone());
                reused += 1;
                continue;
            }
        }

        read += 1;
        match tags::read(&path) {
            Ok(tags) => {
                let resolved = pure::resolve(tags.fields, &path);
                let relative_dir = path
                    .parent()
                    .and_then(|parent| parent.strip_prefix(folder).ok())
                    .map(|relative| relative.to_string_lossy().to_string())
                    .unwrap_or_default();
                let album_key =
                    pure::track_album_key(&resolved.album_artist, &resolved.album, &relative_dir);
                let artwork = tags
                    .cover
                    .and_then(|cover| cache_cover(artwork_dir, &album_key, cover))
                    // A file with no album tag belongs to no album, so the folder's own cover is
                    // the only artwork there is. A file that carried its own cover keeps it.
                    .or_else(|| {
                        if resolved.album.trim().is_empty() {
                            path.parent()
                                .and_then(|parent| cache_folder_cover(artwork_dir, parent, folder))
                        } else {
                            None
                        }
                    });
                tracks.push(LocalTrack {
                    id: key.clone(),
                    path: key.clone(),
                    title: resolved.title,
                    artist: resolved.artist,
                    album_artist: resolved.album_artist,
                    album: resolved.album,
                    album_key,
                    track_number: resolved.track,
                    disc_number: resolved.disc,
                    year: resolved.year,
                    duration_ms: tags.duration_ms,
                    artwork,
                    lyrics: pure::lyrics_beside(&path).map(|lyrics| lyrics.display().to_string()),
                    guessed: resolved.guessed,
                });
                // Only a file that was read goes into the manifest: one that could not be read is
                // tried again next time rather than being remembered as done.
                seen.insert(key, entry);
            }
            Err(message) => unreadable.push(ScanError { path: key, message }),
        }
    }

    // The same song twice in one folder is one track. The file that loses is reported rather
    // than dropped, so the person can see which one was chosen and move it if they disagree.
    let (deduped, duplicates) = pure::dedupe(&tracks);
    let mut tracks = deduped;
    for path in duplicates {
        unreadable.push(ScanError {
            path,
            message: "duplicate of another file".to_string(),
        });
    }

    let changes = pure::diff(manifest, &seen);
    // A track that left the folder leaves the index with it.
    let removed: Vec<&str> = changes.removed.iter().map(String::as_str).collect();
    tracks.retain(|track| !removed.contains(&track.path.as_str()));
    tracks.sort_by(|left, right| left.path.cmp(&right.path));

    ScanReport {
        folder: folder.display().to_string(),
        tracks,
        added: changes.added.len(),
        changed: changes.changed.len(),
        removed: changes.removed.len(),
        read,
        reused,
        unreadable,
        seen,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_walk_finds_audio_and_ignores_everything_else() {
        let root = std::env::temp_dir().join(format!("cassette-walk-{}", std::process::id()));
        let nested = root.join("Album");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(root.join("cover.jpg"), b"x").unwrap();
        std::fs::write(nested.join("one.mp3"), b"x").unwrap();
        std::fs::write(nested.join("two.flac"), b"x").unwrap();
        std::fs::write(nested.join("notes.txt"), b"x").unwrap();

        let mut found = Vec::new();
        walk(&root, &mut found);
        found.sort();
        assert_eq!(found.len(), 2);
        assert!(found[0].ends_with("one.mp3"));
        assert!(found[1].ends_with("two.flac"));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn an_unreadable_file_is_reported_every_scan_and_never_remembered() {
        let root = std::env::temp_dir().join(format!("cassette-bad-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        // Not an audio container at all: the walk finds it by its extension and the tag reader
        // refuses it, which is the unreadable case.
        std::fs::write(root.join("broken.mp3"), b"not a frame").unwrap();
        let artwork = root.join("artwork");

        let first = scan(&root, &artwork, &Index::default(), &BTreeMap::new());
        assert_eq!(first.unreadable.len(), 1);
        assert!(first.tracks.is_empty());
        // Nothing about it went into the manifest, so the next scan has to try it again.
        assert!(first.seen.is_empty());

        let second = scan(&root, &artwork, &Index::default(), &first.seen);
        assert_eq!(
            second.unreadable.len(),
            1,
            "the second scan reports it again"
        );
        assert!(
            second.seen.is_empty(),
            "and still remembers nothing about it"
        );
        assert_eq!(second.read, 1, "it was read again rather than skipped");

        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_scan_of_a_missing_folder_is_empty_rather_than_a_failure() {
        let missing = std::env::temp_dir().join("cassette-does-not-exist-anywhere");
        let artwork = std::env::temp_dir().join("cassette-artwork-none");
        let report = scan(&missing, &artwork, &Index::default(), &BTreeMap::new());
        assert!(report.tracks.is_empty());
        assert_eq!(report.read, 0);
    }
}
