//! The local library: a folder the person chose, read into an index that can be listed and
//! re-scanned without being read again.
//!
//! This module is the data half of "your own music". It reads files and answers questions about
//! them; nothing here plays anything, and nothing here knows what Spotify is. The index and the
//! manifest live in the app's data folder, so a scan survives a restart and a re-scan only opens
//! the files that moved.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

pub mod manifest;
pub mod pure;
pub mod scan;
pub mod tags;

use pure::{AlbumSummary, ManifestEntry};
use scan::{Index, LocalTrack, ScanReport};

/// Whether this build offers the local library.
///
/// The interface has the same answer at build time (`__LOCAL_LIBRARY__` in `vite.config.ts`),
/// because a screen decides what to draw before it runs. This one exists for the half a screen
/// cannot reach: the asset protocol scope is granted from here, and a grant is not something the
/// interface can take back. With the feature off and this left on, a folder remembered from an
/// earlier run would still be readable by the webview, for a feature nobody can turn on.
///
/// Off is the shipped state again. Turning it on is this line and the flag in `vite.config.ts`, and
/// the two have to agree: with the interface on and this off, the shelf lists tapes whose files the
/// player cannot open. `src/lib/local/feature.test.ts` reads both and fails if they disagree.
pub const LOCAL_LIBRARY_ENABLED: bool = false;

/// What a command answers while the build does not offer the local library. Nothing in the
/// interface reaches these, so this is for the person who finds them anyway.
const OFF: &str = "Local files are switched off in this build.";

/// What the person chose, remembered so a scan never asks twice.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Settings {
    folder: Option<String>,
}

/// One page of albums, for an interface that asks a screen at a time.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumPage {
    pub albums: Vec<AlbumSummary>,
    pub total: usize,
    pub offset: usize,
    pub next: Option<usize>,
}

/// Everything this module keeps, in one place under the app's data folder.
struct Store {
    base: PathBuf,
}

impl Store {
    fn new(app: &tauri::AppHandle) -> Result<Self, String> {
        let base = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Cassette could not locate its app data folder: {error}"))?
            .join("local");
        Ok(Self { base })
    }

    fn settings(&self) -> PathBuf {
        self.base.join("settings.json")
    }

    fn index(&self) -> PathBuf {
        self.base.join("index.json")
    }

    fn manifest(&self) -> PathBuf {
        self.base.join("manifest.json")
    }

    /// The last scan's report, kept so Settings can say what it found after a restart.
    fn report(&self) -> PathBuf {
        self.base.join("report.json")
    }

    fn artwork(&self) -> PathBuf {
        self.base.join("artwork")
    }

    fn read_settings(&self) -> Settings {
        manifest::load(&self.settings()).unwrap_or_default()
    }

    fn read_index(&self) -> Index {
        manifest::load(&self.index()).unwrap_or_default()
    }

    fn read_manifest(&self) -> BTreeMap<String, ManifestEntry> {
        manifest::load(&self.manifest()).unwrap_or_default()
    }
}

/// Let the webview read the files in this folder.
///
/// A path on disk becomes `http://asset.localhost/...` for the audio element and for a cover, and
/// the asset protocol refuses anything outside its scope. The scope starts empty and this is what
/// fills it: the folder the person picked, and nothing else. Called at the pick, at every scan,
/// and at launch for a folder that was chosen in an earlier run.
pub fn allow_folder(app: &tauri::AppHandle, folder: &str) -> Result<(), String> {
    app.asset_protocol_scope()
        .allow_directory(PathBuf::from(folder), true)
        .map_err(|error| format!("Cassette could not open that folder to the player: {error}"))
}

/// Allow the folder an earlier run remembered, so a restart does not lose the player's access.
pub fn allow_stored_folder(app: &tauri::AppHandle) -> Result<(), String> {
    // Nothing is allowed while the feature is off. The scope is not remembered on disk, so a launch
    // that skips this leaves a folder from an earlier run unreadable, which is what off means.
    if !LOCAL_LIBRARY_ENABLED {
        return Ok(());
    }
    let store = Store::new(app)?;
    match store.read_settings().folder {
        Some(folder) => allow_folder(app, &folder),
        None => Ok(()),
    }
}

/// Ask for the folder the local library lives in, and remember it.
#[tauri::command]
pub async fn local_pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    // The pick is the only way a folder gets chosen, and it is also the first grant: refusing here
    // keeps the asset protocol scope empty in a build that does not offer the feature.
    if !LOCAL_LIBRARY_ENABLED {
        return Err(OFF.to_string());
    }
    let handle = app.clone();
    // The dialog blocks, so it is not run on the thread that draws the window.
    let picked =
        tauri::async_runtime::spawn_blocking(move || handle.dialog().file().blocking_pick_folder())
            .await
            .map_err(|error| format!("Cassette could not open the folder chooser: {error}"))?;

    let Some(picked) = picked else {
        // Closing the dialog is not a choice, so nothing is remembered.
        return Ok(None);
    };
    let folder = picked
        .into_path()
        .map_err(|error| format!("Cassette could not read that folder: {error}"))?;
    let folder = folder.display().to_string();

    let store = Store::new(&app)?;
    manifest::save(
        &store.settings(),
        &Settings {
            folder: Some(folder.clone()),
        },
    )?;
    // The folder is readable by the webview from this moment: without this the shelf shows tapes
    // and every one of them fails to play, because the asset protocol has no scope for it.
    allow_folder(&app, &folder)?;
    Ok(Some(folder))
}

/// Scan the chosen folder. A second scan of an unchanged folder opens no files.
#[tauri::command]
pub async fn local_scan(app: tauri::AppHandle) -> Result<ScanReport, String> {
    // A scan re-grants the folder, so it is the second way the scope gets filled. Off means it does
    // not run at all rather than running and reporting nothing.
    if !LOCAL_LIBRARY_ENABLED {
        return Err(OFF.to_string());
    }
    let store = Store::new(&app)?;
    let Some(folder) = store.read_settings().folder else {
        return Err("No folder has been chosen yet.".to_string());
    };
    let root = PathBuf::from(&folder);
    if !root.is_dir() {
        return Err(format!("That folder is not there any more: {folder}"));
    }
    // A scan is also the moment a folder chosen in an earlier run is allowed again, so a restart
    // cannot leave the shelf with tapes it cannot read.
    allow_folder(&app, &folder)?;

    let artwork = store.artwork();
    let previous = store.read_index();
    let manifest = store.read_manifest();

    let report = tauri::async_runtime::spawn_blocking(move || {
        scan::scan(&root, &artwork, &previous, &manifest)
    })
    .await
    .map_err(|error| format!("Cassette could not finish the scan: {error}"))?;

    // The index and the manifest are written together: an index that disagrees with its manifest
    // would re-read everything, or skip something it never read.
    manifest::save(
        &store.index(),
        &Index {
            folder: report.folder.clone(),
            tracks: report.tracks.clone(),
        },
    )?;
    manifest::save(&store.manifest(), &report.seen)?;
    // The report outlives the window it was produced in: the skipped list is the only place a
    // person finds out which files did not import, and it has to survive a restart to be useful.
    manifest::save(
        &store.report(),
        &StoredReport {
            scanned_at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|elapsed| elapsed.as_secs())
                .unwrap_or(0),
            report: report.clone(),
        },
    )?;
    Ok(report)
}

/// One page of albums. The album view and the crate ask for albums, never for tracks: paging by
/// track splits an album across a page boundary, so half of it lands in one place and half in
/// another. The unit of a page is the album.
#[tauri::command]
pub fn local_albums(
    app: tauri::AppHandle,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<AlbumPage, String> {
    let store = Store::new(&app)?;
    let index = store.read_index();
    let all = pure::albums(&index.tracks);
    let (albums, next) = pure::album_page(&all, offset.unwrap_or(0), limit.unwrap_or(100));
    Ok(AlbumPage {
        albums,
        total: all.len(),
        offset: offset.unwrap_or(0).min(all.len()),
        next: (next < all.len()).then_some(next),
    })
}

/// One album's tracks, in playing order. This is the within-an-album read: it is not paged,
/// because an album is one thing to open.
#[tauri::command]
pub fn local_tracks(app: tauri::AppHandle, album_key: String) -> Result<Vec<LocalTrack>, String> {
    let store = Store::new(&app)?;
    let index = store.read_index();
    Ok(pure::album_tracks(&index.tracks, &album_key))
}

/// The words beside a track, as the scan found them: a `.lrc` first, a `.txt` after it.
///
/// Read here rather than in the interface, because the interface has no business opening a path
/// the scan chose. A file that cannot be read is `None` and not an error: the song plays either
/// way, and a missing lyric sheet is the ordinary case rather than a fault.
#[tauri::command]
pub fn local_lyrics(path: String) -> Result<Option<String>, String> {
    let file = std::path::Path::new(&path);
    if !file.is_file() {
        return Ok(None);
    }
    Ok(std::fs::read_to_string(file).ok())
}

/// The cached cover for an album, if the scan pulled one out.
#[tauri::command]
pub fn local_artwork(app: tauri::AppHandle, album_key: String) -> Result<Option<String>, String> {
    let store = Store::new(&app)?;
    let stem = pure::artwork_file_stem(&album_key);
    for extension in ["jpg", "png", "gif", "bmp", "tiff"] {
        let candidate = store.artwork().join(format!("{stem}.{extension}"));
        if candidate.is_file() {
            return Ok(Some(candidate.display().to_string()));
        }
    }
    Ok(None)
}

/// Forget the folder, the index, the manifest and the cached covers.
#[tauri::command]
pub fn local_forget(app: tauri::AppHandle) -> Result<(), String> {
    let store = Store::new(&app)?;
    for file in [store.settings(), store.index(), store.manifest()] {
        if file.exists() {
            std::fs::remove_file(&file)
                .map_err(|error| format!("could not remove {}: {error}", file.display()))?;
        }
    }
    if store.artwork().exists() {
        std::fs::remove_dir_all(store.artwork())
            .map_err(|error| format!("could not clear the artwork cache: {error}"))?;
    }
    Ok(())
}

/// What the interface needs to draw the folder row without scanning anything.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalStatus {
    /// The folder the person chose, if they have chosen one.
    pub folder: Option<String>,
    /// False when the folder has been moved, renamed or unmounted since it was chosen.
    pub present: bool,
    /// How many tracks the index holds.
    pub tracks: usize,
    /// How many albums those tracks make, which is the unit the shelf pages over.
    pub albums: usize,
    /// When the stored report was written, in seconds since the Unix epoch.
    pub scanned_at: Option<u64>,
    /// What the last scan found, if one has run since the folder was chosen.
    pub report: Option<ScanReport>,
    /// The extensions the scanner reads, from the scanner's own list rather than a second copy.
    pub formats: Vec<String>,
}

/// A scan report with the moment it was written, so the screen can say how old it is.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredReport {
    pub scanned_at: u64,
    pub report: ScanReport,
}

/// The chosen folder and what the index holds, read without scanning.
///
/// Settings needs this so a restart does not make the app look as if it has forgotten the folder.
/// It reads and returns; it never scans, writes or touches the index.
#[tauri::command]
pub fn local_status(app: tauri::AppHandle) -> Result<LocalStatus, String> {
    let store = Store::new(&app)?;
    let index = store.read_index();
    let folder = store.read_settings().folder.or_else(|| {
        if index.folder.is_empty() {
            None
        } else {
            Some(index.folder.clone())
        }
    });
    let present = folder
        .as_ref()
        .is_some_and(|chosen| PathBuf::from(chosen).is_dir());
    let albums = index
        .tracks
        .iter()
        .map(|track| track.album_key.as_str())
        .collect::<std::collections::BTreeSet<_>>()
        .len();
    let stored: Option<StoredReport> = manifest::load(&store.report());
    let scanned_at = stored.as_ref().map(|held| held.scanned_at);
    let report = stored.map(|held| held.report);
    Ok(LocalStatus {
        folder,
        present,
        tracks: index.tracks.len(),
        albums,
        scanned_at,
        report,
        formats: pure::AUDIO_EXTENSIONS
            .iter()
            .map(|extension| extension.to_string())
            .collect(),
    })
}
