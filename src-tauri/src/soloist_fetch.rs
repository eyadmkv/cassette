//! Fetching Spotify Soloist from Spotify's own distribution.
//!
//! Cassette must not redistribute the Soloist executable, so it downloads the
//! current Windows x64 archive from Spotify's CDN instead, checks what came
//! back, and unpacks it into the app-data directory the supervisor already
//! resolves. The same function serves the installer step and the first-launch
//! fallback, so the two can never drift apart.

use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Spotify's official Windows x64 build. Nothing of Spotify's is mirrored or
/// bundled; this is the only place Cassette gets the executable from.
pub const DOWNLOAD_URL: &str =
    "https://soloist-builds.spotifycdn.com/soloist_release_windows_x86_64.zip";

const EXECUTABLE_NAME: &str = "soloist.exe";
const MIN_ARCHIVE_BYTES: usize = 1_000_000;
const MAX_ARCHIVE_BYTES: usize = 100 * 1024 * 1024;

const DOWNLOAD_FAILED: &str = "Cassette could not download Spotify Soloist.";
const VERIFY_FAILED: &str = "Cassette did not trust the Spotify Soloist download.";
const UNPACK_FAILED: &str = "Cassette could not unpack Spotify Soloist.";

/// Where the executable lives, beside Soloist's own data and cache folders.
pub fn install_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("soloist")
}

/// Make sure a runnable Soloist is installed, fetching Spotify's current build
/// when the machine has none.
pub fn ensure_installed(app_data_dir: &Path) -> Result<PathBuf, String> {
    let directory = install_dir(app_data_dir);
    let destination = directory.join(EXECUTABLE_NAME);
    if destination.is_file() {
        return Ok(destination);
    }

    fs::create_dir_all(&directory)
        .map_err(|error| format!("Cassette could not create its Soloist folder: {error}"))?;

    let archive = download()?;
    verify_archive(&archive)?;

    let staging = directory.join(format!("staging-{}", nonce()));
    let staged = match unpack_into(&archive, &staging) {
        Ok(path) => path,
        Err(error) => {
            remove_quietly(&staging);
            return Err(error);
        }
    };
    if let Err(error) = verify_executable(&staged) {
        remove_quietly(&staging);
        return Err(error);
    }

    if destination.exists() {
        let _ = fs::remove_file(&destination);
    }
    if let Err(error) = fs::rename(&staged, &destination) {
        remove_quietly(&staging);
        return Err(format!("Cassette could not install Soloist: {error}"));
    }
    remove_quietly(&staging);
    Ok(destination)
}

fn download() -> Result<Vec<u8>, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|error| format!("{DOWNLOAD_FAILED} {error} Download it from {DOWNLOAD_URL}"))?;

    let response = client
        .get(DOWNLOAD_URL)
        .send()
        .map_err(|error| format!("{DOWNLOAD_FAILED} {error} Download it from {DOWNLOAD_URL}"))?;

    if !response.status().is_success() {
        let status = response.status();
        return Err(format!(
            "{DOWNLOAD_FAILED} Spotify answered {status}. Download it from {DOWNLOAD_URL}"
        ));
    }

    // A redirect or a captive portal can answer 200 with something that is not
    // Spotify's build, so the host the bytes actually came from is checked too.
    let host = response.url().host_str().unwrap_or("").to_string();
    if !is_spotify_host(&host) {
        return Err(format!(
            "{VERIFY_FAILED} The download came from {host}. Download it from {DOWNLOAD_URL}"
        ));
    }

    let bytes = response
        .bytes()
        .map_err(|error| format!("{DOWNLOAD_FAILED} {error} Download it from {DOWNLOAD_URL}"))?;
    Ok(bytes.to_vec())
}

/// Only Spotify's own build host is trusted to serve the executable.
fn is_spotify_host(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    host == "soloist-builds.spotifycdn.com" || host.ends_with(".spotifycdn.com")
}

fn verify_archive(archive: &[u8]) -> Result<(), String> {
    if archive.len() < MIN_ARCHIVE_BYTES || archive.len() > MAX_ARCHIVE_BYTES {
        return Err(format!(
            "{VERIFY_FAILED} The download was {} bytes, which is not a Soloist archive. Download it from {DOWNLOAD_URL}",
            archive.len()
        ));
    }
    if !archive.starts_with(b"PK\x03\x04") {
        return Err(format!(
            "{VERIFY_FAILED} The download was not a zip archive. Download it from {DOWNLOAD_URL}"
        ));
    }
    Ok(())
}

/// Unpack the executable into a staging folder, so a failed download can never
/// leave a half-written install behind.
fn unpack_into(archive: &[u8], staging: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(staging).map_err(|error| format!("{UNPACK_FAILED} {error}"))?;

    let reader = Cursor::new(archive);
    let mut zip = zip::ZipArchive::new(reader)
        .map_err(|error| format!("{UNPACK_FAILED} The archive could not be read: {error}"))?;

    for index in 0..zip.len() {
        let mut entry = zip
            .by_index(index)
            .map_err(|error| format!("{UNPACK_FAILED} {error}"))?;
        if !entry.is_file() {
            continue;
        }
        // Only the file name is used, so an archive cannot steer the write out
        // of the staging folder with a path of its own.
        let name = match entry.name() {
            Ok(name) => name.to_string(),
            Err(error) => return Err(format!("{UNPACK_FAILED} {error}")),
        };
        let file_name = name.rsplit('/').next().unwrap_or("").to_string();
        if !file_name.eq_ignore_ascii_case(EXECUTABLE_NAME) {
            continue;
        }

        let target = staging.join(EXECUTABLE_NAME);
        let mut file =
            fs::File::create(&target).map_err(|error| format!("{UNPACK_FAILED} {error}"))?;
        std::io::copy(&mut entry, &mut file).map_err(|error| format!("{UNPACK_FAILED} {error}"))?;
        file.flush()
            .map_err(|error| format!("{UNPACK_FAILED} {error}"))?;
        return Ok(target);
    }

    Err(format!(
        "{UNPACK_FAILED} The archive did not contain {EXECUTABLE_NAME}. Download it from {DOWNLOAD_URL}"
    ))
}

/// The unpacked file has to answer as a Spotify Soloist build before Cassette
/// will run it.
fn verify_executable(path: &Path) -> Result<(), String> {
    let build = crate::soloist::read_build_info(path)
        .map_err(|error| format!("{VERIFY_FAILED} {error}"))?;
    if build.build_date.is_none() {
        return Err(format!(
            "{VERIFY_FAILED} The downloaded file did not report a Soloist build date. Download it from {DOWNLOAD_URL}"
        ));
    }
    Ok(())
}

fn remove_quietly(path: &Path) {
    let _ = fs::remove_dir_all(path);
}

fn nonce() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_spotifys_own_build_hosts() {
        assert!(is_spotify_host("soloist-builds.spotifycdn.com"));
        assert!(is_spotify_host("SOLOIST-BUILDS.SPOTIFYCDN.COM"));
        assert!(is_spotify_host("edge.spotifycdn.com"));
    }

    #[test]
    fn rejects_lookalike_hosts() {
        assert!(!is_spotify_host("spotifycdn.com.example.test"));
        assert!(!is_spotify_host("notspotifycdn.com"));
        assert!(!is_spotify_host(""));
    }

    #[test]
    fn rejects_a_download_that_is_not_a_zip() {
        let payload = vec![0u8; MIN_ARCHIVE_BYTES + 1];
        assert!(verify_archive(&payload).is_err());
    }

    #[test]
    fn rejects_a_zip_that_is_too_small_to_be_soloist() {
        assert!(verify_archive(b"PK\x03\x04short").is_err());
    }
}
