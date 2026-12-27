//! Fetching Spotify Soloist from Spotify's own distribution.
//!
//! Cassette must not redistribute the Soloist executable, so it downloads the
//! current Windows x64 archive from Spotify's CDN instead, checks what came
//! back, and unpacks it into the app-data directory the supervisor already
//! resolves. The same function serves the installer step and the first-launch
//! fallback, so the two can never drift apart.

use std::fs;
use std::io::{Cursor, Read};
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

const CHOICE_FILE: &str = "soloist-download-choice.txt";

/// Where the executable lives, beside Soloist's own data and cache folders.
pub fn install_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("soloist")
}

/// Remember what the person decided at install time, so a later start cannot
/// quietly download something they turned down.
pub fn record_choice(app_data_dir: &Path, accepted: bool) -> Result<(), String> {
    let path = app_data_dir.join(CHOICE_FILE);
    std::fs::create_dir_all(app_data_dir)
        .map_err(|error| format!("Cassette could not create its settings folder: {error}"))?;
    let value = if accepted { "accepted" } else { "declined" };
    std::fs::write(path, value)
        .map_err(|error| format!("Cassette could not record the Soloist choice: {error}"))
}

/// True only when the person explicitly turned the download down.
pub fn download_declined(app_data_dir: &Path) -> bool {
    match std::fs::read_to_string(app_data_dir.join(CHOICE_FILE)) {
        Ok(value) => value.trim().eq_ignore_ascii_case("declined"),
        Err(_) => false,
    }
}

/// Called after an explicit download, so a declined choice stops applying.
pub fn clear_choice(app_data_dir: &Path) {
    let _ = std::fs::remove_file(app_data_dir.join(CHOICE_FILE));
}

/// Make sure a runnable Soloist is installed, fetching Spotify's current build
/// when the machine has none. `force` replaces a build that is already there,
/// which is what Settings needs when the installed one is expired or broken.
pub fn ensure_installed(app_data_dir: &Path, force: bool) -> Result<PathBuf, String> {
    let directory = install_dir(app_data_dir);
    let destination = directory.join(EXECUTABLE_NAME);
    if !force && destination.is_file() {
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

    // rename replaces the file on Windows, so there is no window in which the
    // installed executable does not exist.
    if let Err(error) = fs::rename(&staged, &destination) {
        remove_quietly(&staging);
        return Err(format!("Cassette could not install Soloist: {error}"));
    }
    remove_quietly(&staging);
    Ok(destination)
}

fn download() -> Result<Vec<u8>, String> {
    let client = reqwest::blocking::Client::builder()
        .https_only(true)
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

    // Read at most one byte past the limit, so an endless or lying body cannot
    // fill memory before the size check runs.
    let mut bytes = Vec::new();
    let mut reader = response.take(MAX_ARCHIVE_BYTES as u64 + 1);
    reader
        .read_to_end(&mut bytes)
        .map_err(|error| format!("{DOWNLOAD_FAILED} {error} Download it from {DOWNLOAD_URL}"))?;
    Ok(bytes)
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
        file.sync_all()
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

/// The build Spotify is serving right now, read from the archive's own
/// headers. A HEAD request costs a few hundred bytes, so this is cheap enough
/// to ask on every launch.
pub fn latest_build_date() -> Result<Option<String>, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| format!("{DOWNLOAD_FAILED} {error}"))?;
    let response = client
        .head(DOWNLOAD_URL)
        .send()
        .map_err(|error| format!("{DOWNLOAD_FAILED} {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "{DOWNLOAD_FAILED} Spotify answered {}.",
            response.status()
        ));
    }
    let host = response.url().host_str().unwrap_or("").to_string();
    if !is_spotify_host(&host) {
        return Err(format!("{VERIFY_FAILED} The answer came from {host}."));
    }
    let header = match response.headers().get(reqwest::header::LAST_MODIFIED) {
        Some(value) => value,
        None => return Ok(None),
    };
    let text = header.to_str().unwrap_or("");
    Ok(parse_http_date(text))
}

/// Read the day out of an HTTP date such as `Fri, 25 Dec 2026 18:25:07 GMT`.
fn parse_http_date(text: &str) -> Option<String> {
    let mut parts = text.split_whitespace();
    let _weekday = parts.next()?;
    let day: i64 = parts.next()?.parse().ok()?;
    let month = match parts.next()? {
        "Jan" => 1,
        "Feb" => 2,
        "Mar" => 3,
        "Apr" => 4,
        "May" => 5,
        "Jun" => 6,
        "Jul" => 7,
        "Aug" => 8,
        "Sep" => 9,
        "Oct" => 10,
        "Nov" => 11,
        "Dec" => 12,
        _ => return None,
    };
    let year: i64 = parts.next()?.parse().ok()?;
    if !(1..=31).contains(&day) {
        return None;
    }
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

/// Download a newer build into a staging folder when Spotify is serving one.
/// Nothing is swapped in here: a running executable cannot be replaced on
/// Windows, so the swap waits for the next start.
pub fn stage_update(app_data_dir: &Path) -> Result<(), String> {
    let installed = installed_build_date(app_data_dir);
    let remote = latest_build_date()?;
    let (installed, remote) = match (installed, remote) {
        (Some(installed), Some(remote)) => (installed, remote),
        _ => return Ok(()),
    };
    if remote <= installed {
        return Ok(());
    }

    let archive = download()?;
    verify_archive(&archive)?;
    let staging = install_dir(app_data_dir).join("update");
    remove_quietly(&staging);
    let staged = unpack_into(&archive, &staging)?;
    if let Err(error) = verify_executable(&staged) {
        remove_quietly(&staging);
        return Err(error);
    }
    Ok(())
}

/// Swap a staged build in. Called before the daemon starts, when no process is
/// holding the executable open.
pub fn apply_staged_update(app_data_dir: &Path) -> Result<(), String> {
    let directory = install_dir(app_data_dir);
    let staged = directory.join("update").join(EXECUTABLE_NAME);
    if !staged.is_file() {
        return Ok(());
    }
    verify_executable(&staged)?;
    let destination = directory.join(EXECUTABLE_NAME);
    fs::rename(&staged, &destination)
        .map_err(|error| format!("Cassette could not install the Soloist update: {error}"))?;
    remove_quietly(&directory.join("update"));
    Ok(())
}

fn installed_build_date(app_data_dir: &Path) -> Option<String> {
    let executable = install_dir(app_data_dir).join(EXECUTABLE_NAME);
    let build = crate::soloist::read_build_info(&executable).ok()?;
    build.build_date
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
    fn reads_the_day_out_of_an_http_date() {
        assert_eq!(
            parse_http_date("Fri, 25 Dec 2026 18:25:07 GMT"),
            Some("2026-12-25".to_string())
        );
        assert_eq!(parse_http_date("nonsense"), None);
        assert_eq!(parse_http_date("Fri, 25 Foo 2026 18:25:07 GMT"), None);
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
