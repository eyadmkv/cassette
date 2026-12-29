//! The parts of a local scan that need no disk, no tag crate and no window.
//!
//! Everything here is decided from a path, a name or two maps, so the rules that quietly go wrong
//! on a real library - what counts as audio, what a missing tag falls back to, what a second scan
//! considers changed - can be read and tested on their own.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::scan::LocalTrack;
use std::path::{Path, PathBuf};

/// The containers a person's own library is actually in. Anything else in the folder is ignored
/// rather than reported: a cover.jpg beside the tracks is not a failure.
pub const AUDIO_EXTENSIONS: &[&str] = &["mp3", "m4a", "flac", "ogg", "opus", "wav"];

/// Is this one of the files a scan reads?
pub fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| AUDIO_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// A lyrics file that sits beside the track: `.lrc` first, because it carries timing, then `.txt`.
pub fn lyrics_beside(path: &Path) -> Option<PathBuf> {
    for extension in ["lrc", "txt"] {
        let candidate = path.with_extension(extension);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// What the tags said, before anything is guessed. Every field is optional because a file is
/// allowed to carry none of them.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct TagFields {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    pub album: Option<String>,
    pub track: Option<u32>,
    pub disc: Option<u32>,
    pub year: Option<u32>,
}

/// The fields a track is shown by once the guesses are in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resolved {
    pub title: String,
    pub artist: String,
    pub album_artist: String,
    pub album: String,
    pub track: Option<u32>,
    pub disc: Option<u32>,
    pub year: Option<u32>,
    /// The fields that came from the path rather than from a tag, so the interface can say so.
    pub guessed: Vec<String>,
}

/// The folder a file stands in, which is the album name when nothing says otherwise.
fn folder_name(path: &Path) -> Option<String> {
    path.parent()
        .and_then(Path::file_name)
        .and_then(|name| name.to_str())
        .map(str::to_string)
        .filter(|name| !name.trim().is_empty())
}

/// `Artist - Title` is the shape most libraries are named in, so it is read before the plain stem.
fn split_stem(path: &Path) -> (Option<String>, String) {
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or_default()
        .trim()
        .to_string();
    match stem.split_once(" - ") {
        Some((artist, title)) if !artist.trim().is_empty() && !title.trim().is_empty() => {
            (Some(artist.trim().to_string()), title.trim().to_string())
        }
        _ => (None, stem),
    }
}

/// Fill what the tags left empty from the file name and its folder, and name what was filled.
pub fn resolve(fields: TagFields, path: &Path) -> Resolved {
    let (artist_from_name, title_from_name) = split_stem(path);
    let folder = folder_name(path);
    let mut guessed = Vec::new();

    let clean = |value: Option<String>| {
        value
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };

    let title = match clean(fields.title) {
        Some(title) => title,
        None => {
            guessed.push("title".to_string());
            title_from_name
        }
    };
    let artist = match clean(fields.artist) {
        Some(artist) => artist,
        None => {
            guessed.push("artist".to_string());
            artist_from_name
                .clone()
                .unwrap_or_else(|| "Unknown artist".to_string())
        }
    };
    let album_artist = match clean(fields.album_artist) {
        Some(album_artist) => album_artist,
        None => {
            // An album artist is the artist unless something says otherwise, and that is a guess
            // only when neither a tag nor the file name gave one.
            if clean(artist_from_name.clone()).is_none() {
                guessed.push("albumArtist".to_string());
            }
            artist.clone()
        }
    };
    let album = match clean(fields.album) {
        Some(album) => album,
        None => match folder {
            Some(folder) => {
                guessed.push("album".to_string());
                folder
            }
            None => {
                guessed.push("album".to_string());
                "Unknown album".to_string()
            }
        },
    };

    Resolved {
        title,
        artist,
        album_artist,
        album,
        track: fields.track,
        disc: fields.disc,
        year: fields.year,
        guessed,
    }
}

/// What a scan remembers about a file so the next scan can skip it. It is written to the manifest
/// as JSON, so it has to carry serde's derives: without them the manifest cannot be saved at all,
/// which is what the first compile of this module found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestEntry {
    pub size: u64,
    pub modified_ms: u64,
}

impl ManifestEntry {
    /// Same file, untouched: the size and the modification time both have to agree. A file that
    /// was replaced with one the same size still moves its modification time.
    pub fn same_file(&self, other: &ManifestEntry) -> bool {
        self.size == other.size && self.modified_ms == other.modified_ms
    }
}

/// What a second scan makes of a folder, by path.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Changes {
    /// On disk and not in the manifest.
    pub added: Vec<String>,
    /// In the manifest, but the file moved on.
    pub changed: Vec<String>,
    /// In the manifest, and no longer on disk.
    pub removed: Vec<String>,
}

impl Changes {
    /// How many files the scan did not have to open. Only the tests ask, so it is built only for
    /// them: as a lib item clippy is right that nothing in the app calls it.
    #[cfg(test)]
    pub fn unchanged(&self, total_seen: usize) -> usize {
        total_seen.saturating_sub(self.added.len() + self.changed.len())
    }
}

/// Compare what the folder holds now with what the manifest remembers.
pub fn diff(
    manifest: &BTreeMap<String, ManifestEntry>,
    seen: &BTreeMap<String, ManifestEntry>,
) -> Changes {
    let mut changes = Changes::default();
    for (path, entry) in seen {
        match manifest.get(path) {
            None => changes.added.push(path.clone()),
            Some(remembered) if !remembered.same_file(entry) => changes.changed.push(path.clone()),
            Some(_) => {}
        }
    }
    for path in manifest.keys() {
        if !seen.contains_key(path) {
            changes.removed.push(path.clone());
        }
    }
    changes.added.sort();
    changes.changed.sort();
    changes.removed.sort();
    changes
}

/// The key an album's artwork is cached under: album artist and album, never the track, so a
/// twelve track album writes one cover rather than twelve identical ones.
/// One album in the library: the album itself rather than any one of its tracks.
///
/// The album view and the crate page over albums, never over tracks: paging by track splits an
/// album across a page boundary and then sorts each page, so half an album appears in one place
/// and half in another. An album is the unit, so an album is what a page holds.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSummary {
    pub album_key: String,
    pub album: String,
    pub album_artist: String,
    /// The folder this album is, when its tracks carry no album tag. A folder tape's name comes
    /// from its path, so the path has to reach the screen that names it.
    pub folder: Option<String>,
    /// How many discs this album was released on. A spine prints a side only when there is more
    /// than one, because a single disc has nothing to tell apart.
    pub discs: u32,
    pub artwork: Option<String>,
    pub tracks: usize,
}

/// Every album, once, in the order the tracks are read: album artist, then album. Anything with
/// no number sorts last rather than first, and the file's path breaks the final tie so the order
/// never depends on the order the walk happened to find files in.
pub fn albums(tracks: &[LocalTrack]) -> Vec<AlbumSummary> {
    let mut ordered: Vec<&LocalTrack> = tracks.iter().collect();
    ordered.sort_by(|left, right| {
        left.album_artist
            .to_lowercase()
            .cmp(&right.album_artist.to_lowercase())
            .then_with(|| left.album.to_lowercase().cmp(&right.album.to_lowercase()))
            .then_with(|| left.path.cmp(&right.path))
    });
    let mut seen: Vec<AlbumSummary> = Vec::new();
    for track in ordered {
        if let Some(known) = seen
            .iter_mut()
            .find(|album| album.album_key == track.album_key)
        {
            known.tracks += 1;
            known.discs = known.discs.max(track.disc_number.unwrap_or(1));
            // One track carrying a cover is enough: the rest were tagged without one.
            if known.artwork.is_none() && track.artwork.is_some() {
                known.artwork = track.artwork.clone();
            }
            continue;
        }
        seen.push(AlbumSummary {
            album_key: track.album_key.clone(),
            album: track.album.clone(),
            album_artist: track.album_artist.clone(),
            folder: folder_of(track),
            discs: track.disc_number.unwrap_or(1).max(1),
            artwork: track.artwork.clone(),
            tracks: 1,
        });
    }
    seen
}

/// How much a file's format is worth when the same song exists twice: lossless first, then the
/// containers that carry a lossless stream, then a lossy one, then anything this does not know.
fn format_rank(path: &str) -> u8 {
    match path
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_lowercase()
        .as_str()
    {
        "flac" => 0,
        "wav" => 1,
        "m4a" => 2,
        "mp3" => 3,
        _ => 4,
    }
}

/// The better of two files holding the same song, as an ordering.
///
/// The order is the whole rule: lossless before lossy, then the longer copy, then the first by
/// path. It matters because a folder holding the same song as a flac and an mp3 is normal rather
/// than exceptional, and the answer has to be the same on every scan.
fn preferred(left: &LocalTrack, right: &LocalTrack) -> std::cmp::Ordering {
    format_rank(&left.path)
        .cmp(&format_rank(&right.path))
        .then_with(|| right.duration_ms.cmp(&left.duration_ms))
        .then_with(|| left.path.cmp(&right.path))
}

/// One track per song per folder.
///
/// Two files are the same song when they sit in the same folder, their folded titles match, and
/// their durations are within a second of each other. The copy that is kept is the one a person
/// would keep; the other is not dropped silently, it comes back so the scan can report it as a
/// duplicate and the person can see the decision.
pub fn dedupe(tracks: &[LocalTrack]) -> (Vec<LocalTrack>, Vec<String>) {
    let folder_of = |track: &LocalTrack| {
        std::path::Path::new(&track.path)
            .parent()
            .map(|parent| parent.to_string_lossy().to_lowercase())
            .unwrap_or_default()
    };
    let mut groups: Vec<((String, String), Vec<&LocalTrack>)> = Vec::new();
    for track in tracks {
        let key = (folder_of(track), track.title.trim().to_lowercase());
        match groups.iter_mut().find(|(held, _)| *held == key) {
            Some((_, held)) => held.push(track),
            None => groups.push((key, vec![track])),
        }
    }
    let mut kept: Vec<LocalTrack> = Vec::new();
    let mut duplicates: Vec<String> = Vec::new();
    for (_, group) in groups {
        let mut ordered = group;
        ordered.sort_by(|left, right| preferred(left, right));
        let mut winners: Vec<&LocalTrack> = Vec::new();
        for track in ordered {
            let same = winners
                .iter()
                .any(|held| held.duration_ms.abs_diff(track.duration_ms) <= 1000);
            if same {
                duplicates.push(track.path.clone());
            } else {
                winners.push(track);
            }
        }
        kept.extend(winners.into_iter().cloned());
    }
    // The library is read in path order, so the answer does not depend on the walk.
    kept.sort_by(|left, right| left.path.cmp(&right.path));
    (kept, duplicates)
}

/// One album's tracks, in playing order: disc, then track number, then title.
pub fn album_tracks(tracks: &[LocalTrack], album_key: &str) -> Vec<LocalTrack> {
    let mut held: Vec<LocalTrack> = tracks
        .iter()
        .filter(|track| track.album_key == album_key)
        .cloned()
        .collect();
    held.sort_by(|left, right| {
        left.disc_number
            .unwrap_or(u32::MAX)
            .cmp(&right.disc_number.unwrap_or(u32::MAX))
            .then_with(|| {
                left.track_number
                    .unwrap_or(u32::MAX)
                    .cmp(&right.track_number.unwrap_or(u32::MAX))
            })
            .then_with(|| left.title.to_lowercase().cmp(&right.title.to_lowercase()))
            .then_with(|| left.path.cmp(&right.path))
    });
    held
}

/// One page of albums, with the offset the next page starts at, or None at the end. An album is
/// never split: the unit of the page is the album.
pub fn album_page(
    albums: &[AlbumSummary],
    offset: usize,
    limit: usize,
) -> (Vec<AlbumSummary>, usize) {
    let start = offset.min(albums.len());
    let size = limit.max(1);
    let end = (start + size).min(albums.len());
    (albums[start..end].to_vec(), end)
}

/// The key a track files under.
///
/// An album tag names the grouping, so a tagged track files under its album. A track with no tag
/// has no album to file under, and its folder is the only grouping it has: without this, every
/// untagged file in a library shares one empty key and collapses into one album, which is how
/// three hundred loose tracks across forty folders became a single summary.
pub fn track_album_key(album_artist: &str, album: &str, relative_dir: &str) -> String {
    if album.trim().is_empty() {
        folder_artwork_key(relative_dir)
    } else {
        album_key(album_artist, album)
    }
}

/// The folder a folder-keyed album is, or nothing when the album came from a tag.
fn folder_of(track: &LocalTrack) -> Option<String> {
    if !track.album.trim().is_empty() {
        return None;
    }
    Some(
        track
            .album_key
            .strip_prefix("local:folder:")
            .unwrap_or_default()
            .to_string(),
    )
}

pub fn album_key(album_artist: &str, album: &str) -> String {
    format!(
        "{}\u{1f}{}",
        album_artist.trim().to_lowercase(),
        album.trim().to_lowercase()
    )
}

/// The key a folder tape's own cover is cached under, folded the way the interface folds it so
/// both sides ask for the same file.
pub fn folder_artwork_key(relative: &str) -> String {
    let folded: Vec<String> = relative
        .split(['/', '\\'])
        .filter(|segment| !segment.trim().is_empty())
        .map(|segment| {
            // `split_whitespace` already drops the ends, so a `trim` before it is dead work.
            segment
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase()
        })
        .collect();
    format!("local:folder:{}", folded.join("/"))
}

/// A folder's own cover, chosen from the names a person actually uses, in the order the design
/// fixes: the five stems with `.jpg` first, then the same five with `.png`, then with `.jpeg`.
///
/// Compared case-insensitively, because a folder from a camera roll is not lower-case, and only
/// ever at the folder's root: a wrong cover on the wrong tape is worse than a blank one, so there
/// is no search into subfolders and no guessing from whatever image happens to be there.
pub fn folder_cover(names: &[String]) -> Option<String> {
    const STEMS: [&str; 5] = ["cover", "folder", "front", "album", "artwork"];
    for extension in ["jpg", "png", "jpeg"] {
        for stem in STEMS {
            let wanted = format!("{stem}.{extension}");
            if let Some(found) = names.iter().find(|name| name.to_lowercase() == wanted) {
                return Some(found.clone());
            }
        }
    }
    None
}

/// A file name for that key. FNV-1a, because it only has to be stable and distinct, and a hash
/// keeps a folder name with a slash or an emoji out of the cache path.
pub fn artwork_file_stem(key: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in key.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x1000_0000_01b3);
    }
    format!("{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(album_artist: &str, album: &str, disc: u32, number: u32, title: &str) -> LocalTrack {
        LocalTrack {
            id: format!("{album_artist}/{album}/{title}"),
            path: format!("/music/{album_artist}/{album}/{number:02}-{title}.mp3"),
            title: title.to_string(),
            artist: album_artist.to_string(),
            album_artist: album_artist.to_string(),
            album: album.to_string(),
            album_key: album_key(album_artist, album),
            track_number: Some(number),
            disc_number: Some(disc),
            year: None,
            duration_ms: 1_000,
            artwork: None,
            lyrics: None,
            guessed: Vec::new(),
        }
    }

    #[test]
    fn an_album_is_never_split_across_a_page() {
        // Five albums of two tracks each, so a page of two albums and a page of three tracks
        // would be different answers to the same question.
        let mut tracks = Vec::new();
        for index in 0..5 {
            let album = format!("Album {index}");
            tracks.push(track("Marina Fell", &album, 1, 1, "one"));
            tracks.push(track("Marina Fell", &album, 1, 2, "two"));
        }
        let all = albums(&tracks);
        assert_eq!(all.len(), 5, "one entry per album, not per track");

        let mut paged = Vec::new();
        let mut offset = 0;
        loop {
            let (page, next) = album_page(&all, offset, 2);
            assert!(page.len() <= 2);
            paged.extend(page.iter().map(|album| album.album.clone()));
            if next >= all.len() {
                break;
            }
            offset = next;
        }
        assert_eq!(paged.len(), 5, "every album appears once and none twice");
        assert_eq!(
            paged,
            all.iter()
                .map(|album| album.album.clone())
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn an_albums_tracks_are_in_playing_order() {
        let mut tracks = vec![
            track("Marina Fell", "Low Tide", 2, 1, "last ferry"),
            track("Marina Fell", "Low Tide", 1, 2, "salt air"),
            track("Marina Fell", "Low Tide", 1, 1, "tidewater"),
        ];
        tracks.reverse();
        let key = album_key("Marina Fell", "Low Tide");
        let held = album_tracks(&tracks, &key);
        assert_eq!(
            held.iter()
                .map(|track| track.title.as_str())
                .collect::<Vec<_>>(),
            vec!["tidewater", "salt air", "last ferry"]
        );
        assert!(album_tracks(&tracks, "someone else").is_empty());
    }

    #[test]
    fn only_audio_containers_are_read() {
        for name in ["a.mp3", "b.M4A", "c.flac", "d.ogg", "e.opus", "f.wav"] {
            assert!(is_audio(Path::new(name)), "{name} should be read");
        }
        for name in ["cover.jpg", "notes.txt", "track", "album.pdf"] {
            assert!(!is_audio(Path::new(name)), "{name} should be ignored");
        }
    }

    #[test]
    fn a_lyrics_file_is_found_by_its_stem() {
        let folder = std::env::temp_dir().join(format!("cassette-lyrics-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let track = folder.join("Artist - Song.flac");
        std::fs::write(&track, b"x").unwrap();
        assert_eq!(lyrics_beside(&track), None);
        std::fs::write(folder.join("Artist - Song.txt"), b"words").unwrap();
        assert_eq!(
            lyrics_beside(&track),
            Some(folder.join("Artist - Song.txt"))
        );
        std::fs::write(folder.join("Artist - Song.lrc"), b"[00:01.00] words").unwrap();
        assert_eq!(
            lyrics_beside(&track),
            Some(folder.join("Artist - Song.lrc"))
        );
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn a_missing_tag_falls_back_to_the_file_name_and_says_so() {
        let path = Path::new("/music/Boards of Canada/Geogaddi/Boards of Canada - Roygbiv.flac");
        let resolved = resolve(TagFields::default(), path);
        assert_eq!(resolved.title, "Roygbiv");
        assert_eq!(resolved.artist, "Boards of Canada");
        assert_eq!(resolved.album, "Geogaddi");
        assert_eq!(resolved.album_artist, "Boards of Canada");
        assert_eq!(resolved.guessed, vec!["title", "artist", "album"]);
    }

    #[test]
    fn tags_win_over_the_name_and_are_not_reported_as_guesses() {
        let path = Path::new("/music/x/y/01 - whatever.mp3");
        let resolved = resolve(
            TagFields {
                title: Some("Everything In Its Right Place".into()),
                artist: Some("Radiohead".into()),
                album_artist: Some("Radiohead".into()),
                album: Some("Kid A".into()),
                track: Some(1),
                disc: Some(1),
                year: Some(2000),
            },
            path,
        );
        assert_eq!(resolved.title, "Everything In Its Right Place");
        assert_eq!(resolved.album, "Kid A");
        assert_eq!(resolved.track, Some(1));
        assert!(resolved.guessed.is_empty(), "nothing was guessed");
    }

    #[test]
    fn an_empty_tag_counts_as_missing() {
        let path = Path::new("/music/a/b/Song.mp3");
        let resolved = resolve(
            TagFields {
                title: Some("   ".into()),
                artist: None,
                ..TagFields::default()
            },
            path,
        );
        assert_eq!(resolved.title, "Song");
        assert!(resolved.guessed.contains(&"title".to_string()));
    }

    #[test]
    fn the_second_scan_sees_only_what_moved() {
        let entry = |size, modified_ms| ManifestEntry { size, modified_ms };
        let mut manifest = BTreeMap::new();
        manifest.insert("a.mp3".to_string(), entry(10, 100));
        manifest.insert("b.mp3".to_string(), entry(20, 200));
        manifest.insert("gone.mp3".to_string(), entry(30, 300));

        let mut seen = BTreeMap::new();
        seen.insert("a.mp3".to_string(), entry(10, 100));
        seen.insert("b.mp3".to_string(), entry(21, 201));
        seen.insert("new.mp3".to_string(), entry(40, 400));

        let changes = diff(&manifest, &seen);
        assert_eq!(changes.added, vec!["new.mp3"]);
        assert_eq!(changes.changed, vec!["b.mp3"]);
        assert_eq!(changes.removed, vec!["gone.mp3"]);
        assert_eq!(changes.unchanged(seen.len()), 1);
    }

    #[test]
    fn a_file_replaced_at_the_same_size_still_counts_as_changed() {
        let manifest = BTreeMap::from([(
            "a.mp3".to_string(),
            ManifestEntry {
                size: 10,
                modified_ms: 100,
            },
        )]);
        let seen = BTreeMap::from([(
            "a.mp3".to_string(),
            ManifestEntry {
                size: 10,
                modified_ms: 111,
            },
        )]);
        assert_eq!(diff(&manifest, &seen).changed, vec!["a.mp3"]);
    }

    #[test]
    fn artwork_is_keyed_by_the_album_not_the_track() {
        let one = album_key("Boards of Canada", "Geogaddi");
        let two = album_key("boards of canada ", " GEOGADDI");
        assert_eq!(one, two);
        assert_ne!(
            one,
            album_key("Boards of Canada", "Music Has the Right to Children")
        );
        assert_eq!(artwork_file_stem(&one).len(), 16);
        assert_ne!(
            artwork_file_stem(&one),
            artwork_file_stem(&album_key("Other", "Geogaddi"))
        );
    }
    #[test]
    fn a_folder_cover_is_chosen_in_the_order_the_design_fixes() {
        let names = vec![
            "artwork.png".to_string(),
            "cover.jpg".to_string(),
            "folder.jpg".to_string(),
        ];
        // The first stem with the first extension wins, whatever order the folder lists them in.
        assert_eq!(folder_cover(&names).as_deref(), Some("cover.jpg"));
        assert_eq!(
            folder_cover(&["album.png".to_string(), "front.jpg".to_string()]).as_deref(),
            Some("front.jpg")
        );
    }

    #[test]
    fn a_folder_cover_is_matched_whatever_case_it_is_written_in() {
        assert_eq!(
            folder_cover(&["COVER.JPG".to_string()]).as_deref(),
            Some("COVER.JPG")
        );
    }

    #[test]
    fn a_folder_with_no_cover_of_its_own_answers_none() {
        assert_eq!(
            folder_cover(&["notes.txt".to_string(), "one.mp3".to_string()]),
            None
        );
        assert_eq!(folder_cover(&[]), None);
    }

    #[test]
    fn a_folder_key_folds_the_path_the_way_the_interface_does() {
        let windows = folder_artwork_key("Eyad\\Kitchen  2019");
        let folded = folder_artwork_key("eyad/kitchen 2019");
        assert_eq!(windows, folded);
        assert_eq!(
            folder_artwork_key("Kitchen 2019"),
            "local:folder:kitchen 2019"
        );
    }
    #[test]
    fn an_untagged_track_files_under_its_folder_rather_than_one_shared_key() {
        let kitchen = track_album_key("", "", "Kitchen 2019");
        let live = track_album_key("", "", "Live 2004");
        assert_ne!(kitchen, live, "two folders are two albums, not one");
        assert_eq!(kitchen, folder_artwork_key("Kitchen 2019"));
        assert_eq!(
            track_album_key("Marina Fell", "Low Tide", "Kitchen"),
            album_key("Marina Fell", "Low Tide")
        );
    }

    #[test]
    fn a_folder_album_carries_its_folder_and_a_tagged_album_carries_none() {
        let mut loose = track("", "", 1, 1, "one");
        loose.album_key = track_album_key("", "", "Kitchen 2019");
        let mut tagged = track("Marina Fell", "Low Tide", 1, 1, "Low Tide");
        tagged.album_key = album_key("Marina Fell", "Low Tide");
        let summaries = albums(&[loose, tagged]);
        let folder = summaries
            .iter()
            .find(|album| album.album.is_empty())
            .expect("the loose file is its own album");
        assert_eq!(folder.folder.as_deref(), Some("kitchen 2019"));
        assert_eq!(folder.tracks, 1);
        let printed = summaries
            .iter()
            .find(|album| !album.album.is_empty())
            .expect("the tagged album is there");
        assert_eq!(printed.folder, None);
    }
    #[test]
    fn a_folder_holding_one_song_twice_keeps_the_lossless_copy() {
        let mut flac = track("", "", 1, 1, "Low Tide");
        flac.path = "/music/Kitchen/Low Tide.flac".to_string();
        flac.album_key = track_album_key("", "", "Kitchen");
        let mut mp3 = track("", "", 1, 1, "Low Tide");
        mp3.path = "/music/Kitchen/Low Tide.mp3".to_string();
        mp3.album_key = track_album_key("", "", "Kitchen");
        mp3.duration_ms = flac.duration_ms - 400;
        let (kept, duplicates) = dedupe(&[mp3.clone(), flac.clone()]);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].path, flac.path);
        assert_eq!(duplicates, vec![mp3.path]);
    }

    #[test]
    fn two_lossless_copies_of_one_song_resolve_by_rank_before_duration() {
        let mut wav = track("", "", 1, 1, "Low Tide");
        wav.path = "/music/Kitchen/Low Tide.wav".to_string();
        wav.duration_ms = 201_000;
        let mut flac = track("", "", 1, 1, "Low Tide");
        flac.path = "/music/Kitchen/Low Tide.flac".to_string();
        flac.duration_ms = 200_500;
        let (kept, _) = dedupe(&[wav, flac.clone()]);
        assert_eq!(kept[0].path, flac.path);
    }

    #[test]
    fn two_recordings_more_than_a_second_apart_are_two_tracks() {
        let mut one = track("", "", 1, 1, "Low Tide");
        one.path = "/music/Kitchen/one.mp3".to_string();
        let mut other = track("", "", 1, 1, "Low Tide");
        other.path = "/music/Kitchen/two.mp3".to_string();
        other.duration_ms = one.duration_ms + 2_000;
        let (kept, duplicates) = dedupe(&[one, other]);
        assert_eq!(kept.len(), 2);
        assert!(duplicates.is_empty());
    }

    #[test]
    fn the_same_song_in_two_folders_is_two_tracks() {
        let mut kitchen = track("", "", 1, 1, "Low Tide");
        kitchen.path = "/music/Kitchen/Low Tide.mp3".to_string();
        let mut live = track("", "", 1, 1, "Low Tide");
        live.path = "/music/Live 2004/Low Tide.mp3".to_string();
        let (kept, duplicates) = dedupe(&[kitchen, live]);
        assert_eq!(kept.len(), 2);
        assert!(duplicates.is_empty());
    }
}
