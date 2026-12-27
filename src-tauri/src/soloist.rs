use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Resolve the Soloist executable without guessing installation locations.
/// A configured path takes precedence when it points to an existing file.
pub fn resolve_executable(
    configured_path: Option<&Path>,
    app_data_dir: &Path,
) -> Result<PathBuf, String> {
    let fallback = app_data_dir.join("soloist").join("soloist.exe");
    let configured = configured_path.filter(|path| !path.as_os_str().is_empty());

    if let Some(path) = configured {
        if path.is_file() {
            return Ok(path.to_path_buf());
        }
    }

    if fallback.is_file() {
        return Ok(fallback);
    }

    let configured_label = configured
        .map(|path| path.display().to_string())
        .unwrap_or_else(|| "(not configured in Cassette settings)".to_string());

    Err(format!(
        "Soloist executable was not found. Checked the Cassette settings path: {configured_label}; and the app-data path: {}.",
        fallback.display()
    ))
}

/// Read the optional executable override saved in Cassette's native settings.
/// This setting contains a path only, so it does not need credential encryption.
pub fn read_configured_executable_path(app: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Cassette could not locate its settings folder: {error}"))?;
    let file = dir.join("soloist-executable-path.txt");
    match std::fs::read_to_string(file) {
        Ok(value) => {
            let value = value.trim();
            if value.is_empty() {
                Ok(None)
            } else {
                Ok(Some(PathBuf::from(value)))
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!(
            "Cassette could not read the Soloist executable setting: {error}"
        )),
    }
}

/// Save or clear the optional executable override used by the resolver.
pub fn save_configured_executable_path(
    app: &tauri::AppHandle,
    value: Option<&str>,
) -> Result<(), String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Cassette could not locate its settings folder: {error}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Cassette could not create its settings folder: {error}"))?;
    let file = dir.join("soloist-executable-path.txt");

    match value.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => std::fs::write(file, value).map_err(|error| {
            format!("Cassette could not save the Soloist executable setting: {error}")
        }),
        None => match std::fs::remove_file(file) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!(
                "Cassette could not clear the Soloist executable setting: {error}"
            )),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_dir() -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "cassette-soloist-path-test-{}-{nonce}",
            std::process::id()
        ))
    }

    #[test]
    fn configured_executable_has_priority() {
        let root = test_dir();
        let configured = root.join("custom").join("soloist.exe");
        let fallback = root.join("app-data").join("soloist").join("soloist.exe");
        fs::create_dir_all(configured.parent().unwrap()).unwrap();
        fs::create_dir_all(fallback.parent().unwrap()).unwrap();
        fs::write(&configured, []).unwrap();
        fs::write(&fallback, []).unwrap();

        assert_eq!(
            resolve_executable(Some(&configured), &root.join("app-data")).unwrap(),
            configured
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn app_data_executable_is_used_when_no_setting_exists() {
        let root = test_dir();
        let fallback = root.join("soloist").join("soloist.exe");
        fs::create_dir_all(fallback.parent().unwrap()).unwrap();
        fs::write(&fallback, []).unwrap();

        assert_eq!(resolve_executable(None, &root).unwrap(), fallback);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_executable_error_names_both_candidates() {
        let root = test_dir();
        let configured = root.join("custom-soloist.exe");
        let fallback = root.join("soloist").join("soloist.exe");
        let error = resolve_executable(Some(&configured), &root).unwrap_err();

        assert!(error.contains(&configured.display().to_string()));
        assert!(error.contains(&fallback.display().to_string()));
    }
}

// ---------------------------------------------------------------------------
// Installed build
// ---------------------------------------------------------------------------

/// Spotify expires each Soloist build 90 days after its build date, and an
/// expired daemon exits with code 10. Cassette reads the installed build up
/// front so the user hears about the expiry before playback stops working.
pub const BUILD_LIFETIME_DAYS: i64 = 90;

/// How close to expiry Cassette starts asking the user to update.
pub const BUILD_WARNING_DAYS: i64 = 14;

const SECONDS_PER_DAY: u64 = 86_400;

/// How long the version check waits before it kills the process.
const VERSION_TIMEOUT: Duration = Duration::from_secs(10);

/// Where the recorded build lives, beside the other native settings.
const BUILD_RECORD_FILE: &str = "soloist-build.json";

const BUILD_RECORD_ERROR: &str = "Cassette could not read the recorded Soloist build";

/// What the installed executable reported for `--version`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuildInfo {
    /// The first line of the version output, which carries the version itself.
    pub version: String,
    /// The build date as `YYYY-MM-DD`, when the output carried one.
    pub build_date: Option<String>,
    /// The trimmed output, kept short, so a support report can quote it.
    pub raw: String,
    /// What the executable exited with, when it exited at all.
    pub exit_code: Option<i32>,
}

impl BuildInfo {
    /// Days left before this build expires, counted from `today`, a day number
    /// since the Unix epoch. `None` when the output carried no usable date.
    pub fn days_remaining(&self, today: i64) -> Option<i64> {
        let date = self.build_date.as_deref()?;
        let (year, month, day) = parse_build_date(date)?;
        Some(days_from_civil(year, month, day) + BUILD_LIFETIME_DAYS - today)
    }
}

/// Today as a day number since the Unix epoch, in UTC.
pub fn today_in_days() -> i64 {
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(elapsed) => (elapsed.as_secs() / SECONDS_PER_DAY) as i64,
        Err(_) => 0,
    }
}

/// A command for the Soloist executable that never shows a console.
///
/// Every place that runs it has to go through here. A console build flashed a
/// window at someone saving their key, which is a fault they should never have
/// to see once, let alone report twice.
pub fn hidden_command(executable: &Path) -> Command {
    let mut command = Command::new(executable);
    // Run it where it lives: a release folder can carry DLLs beside the
    // executable, and a relative load would fail from anywhere else.
    if let Some(directory) = executable.parent() {
        command.current_dir(directory);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Ask the installed executable for its version and build date.
///
/// Soloist documents `--version` as printing the version, build timestamp,
/// build identifiers, platform and architecture, then exiting with code 0.
pub fn read_build_info(executable: &Path) -> Result<BuildInfo, String> {
    let mut command = hidden_command(executable);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = command
        .spawn()
        .map_err(|error| format!("Cassette could not read the Soloist version: {error}"))?;

    // A binary that never exits must not hang the installer, the supervisor or
    // the Settings window, so the wait is bounded and the process is killed.
    let deadline = Instant::now() + VERSION_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Soloist did not report its version within ten seconds.".to_string());
            }
            Ok(None) => thread::sleep(Duration::from_millis(50)),
            Err(error) => {
                return Err(format!(
                    "Cassette could not read the Soloist version: {error}"
                ))
            }
        }
    }

    let output = child
        .wait_with_output()
        .map_err(|error| format!("Cassette could not read the Soloist version: {error}"))?;

    let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
    if text.trim().is_empty() {
        text = String::from_utf8_lossy(&output.stderr).into_owned();
    }
    let mut build = parse_build_info(&text);
    build.exit_code = output.status.code();
    Ok(build)
}

/// What the output actually said, for the message that refuses a file.
///
/// A refusal that only says what was expected leaves the person with nothing to
/// check, so this quotes what came back instead.
pub fn describe_output(build: &BuildInfo) -> String {
    let seen = build.raw.trim();
    if seen.is_empty() {
        return "It printed nothing at all.".to_string();
    }
    let excerpt: String = seen.chars().take(300).collect();
    format!("It printed: {excerpt}")
}

/// Read the version and build date out of `soloist --version` output.
pub fn parse_build_info(text: &str) -> BuildInfo {
    let version = text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("unknown")
        .to_string();
    let build_date = find_build_date(text).map(format_build_date);
    let raw: String = text.trim().chars().take(2_000).collect();
    BuildInfo {
        version,
        build_date,
        raw,
        exit_code: None,
    }
}

/// Find the build date in `--version` output.
///
/// A line that says "build" wins over any other date in the output, so a
/// copyright year or a licence date can never be mistaken for the build date.
/// Spotify documents version, build timestamp, platform and architecture, but
/// the exact wording is theirs to change, so this accepts a date in the shapes
/// a build stamp is written in and a bare Unix timestamp after the word build.
fn find_build_date(text: &str) -> Option<(i64, i64, i64)> {
    let mut fallback = None;
    let mut stamped = None;
    for line in text.lines() {
        let says_build = line.to_ascii_lowercase().contains("build");
        match find_date_in_line(line) {
            Some(date) if says_build => return Some(date),
            Some(date) => {
                if fallback.is_none() {
                    fallback = Some(date);
                }
            }
            None if says_build && stamped.is_none() => {
                stamped = find_timestamp_in_line(line);
            }
            None => {}
        }
    }
    fallback.or(stamped)
}

/// Find the first date in one line, in any shape a build stamp uses.
fn find_date_in_line(line: &str) -> Option<(i64, i64, i64)> {
    let bytes = line.as_bytes();
    // 2026-11-20, 2026/11/20, 2026.11.20, and the same followed by a time.
    if bytes.len() >= 10 {
        for start in 0..=bytes.len() - 10 {
            let window = &bytes[start..start + 10];
            let separator = window[4];
            let separated = matches!(separator, b'-' | b'/' | b'.')
                && window[7] == separator
                && window[..4].iter().all(u8::is_ascii_digit)
                && window[5..7].iter().all(u8::is_ascii_digit)
                && window[8..].iter().all(u8::is_ascii_digit);
            if separated {
                if let Some(date) = checked_date(
                    digits(&window[..4]),
                    digits(&window[5..7]),
                    digits(&window[8..]),
                ) {
                    return Some(date);
                }
            }
        }
    }
    // 20261120, as long as it is a whole number of its own.
    if bytes.len() >= 8 {
        for start in 0..=bytes.len() - 8 {
            let window = &bytes[start..start + 8];
            if !window.iter().all(u8::is_ascii_digit) {
                continue;
            }
            let whole = (start == 0 || !bytes[start - 1].is_ascii_digit())
                && (start + 8 == bytes.len() || !bytes[start + 8].is_ascii_digit());
            if !whole {
                continue;
            }
            if let Some(date) = checked_date(
                digits(&window[..4]),
                digits(&window[4..6]),
                digits(&window[6..]),
            ) {
                return Some(date);
            }
        }
    }
    find_named_date(line)
}

/// Find a date written with a month name: 20 Nov 2026, Nov 20 2026, 20 November 2026.
fn find_named_date(line: &str) -> Option<(i64, i64, i64)> {
    let words: String = line
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character
            } else {
                ' '
            }
        })
        .collect();
    let tokens: Vec<&str> = words.split_whitespace().collect();
    let month = tokens.iter().find_map(|token| month_number(token))?;
    let day = tokens
        .iter()
        .filter(|token| token.len() <= 2 && token.chars().all(|c| c.is_ascii_digit()))
        .filter_map(|token| token.parse::<i64>().ok())
        .find(|day| (1..=31).contains(day))?;
    let year = tokens
        .iter()
        .filter(|token| token.len() == 4 && token.chars().all(|c| c.is_ascii_digit()))
        .filter_map(|token| token.parse::<i64>().ok())
        .find(|year| (1990..=2100).contains(year))?;
    checked_date(year, month, day)
}

fn month_number(token: &str) -> Option<i64> {
    const MONTHS: [&str; 12] = [
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ];
    let lowered = token.to_ascii_lowercase();
    MONTHS
        .iter()
        .position(|month| lowered.starts_with(month))
        .map(|index| index as i64 + 1)
}

/// A build stamp is often literally a Unix timestamp, in seconds or millis.
fn find_timestamp_in_line(line: &str) -> Option<(i64, i64, i64)> {
    for run in line.split(|character: char| !character.is_ascii_digit()) {
        if run.len() < 9 || run.len() > 13 {
            continue;
        }
        let value: i64 = match run.parse() {
            Ok(value) => value,
            Err(_) => continue,
        };
        // Ten digits is seconds, thirteen is milliseconds. Decide by size, so a
        // ten-digit stamp can never be read as milliseconds and land in 1970.
        let seconds = if value >= 100_000_000_000 {
            value / 1_000
        } else {
            value
        };
        let days = seconds.div_euclid(SECONDS_PER_DAY as i64);
        let (year, month, day) = civil_from_days(days);
        if let Some(date) = checked_date(year, month, day) {
            return Some(date);
        }
    }
    None
}

/// A date that a person would recognise as a build date, or nothing.
fn checked_date(year: i64, month: i64, day: i64) -> Option<(i64, i64, i64)> {
    if !(1990..=2100).contains(&year) {
        return None;
    }
    let last_day = days_in_month(year, month);
    if last_day == 0 || day < 1 || day > last_day {
        return None;
    }
    Some((year, month, day))
}

/// The last day of a month, or zero when the month is not a month.
fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap_year(year) => 29,
        2 => 28,
        _ => 0,
    }
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

/// The calendar date for a day number since the Unix epoch.
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let shifted = days + 719_468;
    let era = if shifted >= 0 {
        shifted
    } else {
        shifted - 146_096
    } / 146_097;
    let day_of_era = shifted - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_position = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_position + 2) / 5 + 1;
    let month = if month_position < 10 {
        month_position + 3
    } else {
        month_position - 9
    };
    (if month <= 2 { year + 1 } else { year }, month, day)
}

fn format_build_date((year, month, day): (i64, i64, i64)) -> String {
    format!("{year:04}-{month:02}-{day:02}")
}

fn parse_build_date(date: &str) -> Option<(i64, i64, i64)> {
    let bytes = date.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let shaped = bytes[..4].iter().all(u8::is_ascii_digit)
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[8..].iter().all(u8::is_ascii_digit);
    if !shaped {
        return None;
    }
    Some((
        digits(&bytes[..4]),
        digits(&bytes[5..7]),
        digits(&bytes[8..]),
    ))
}

fn digits(bytes: &[u8]) -> i64 {
    bytes
        .iter()
        .fold(0i64, |value, byte| value * 10 + i64::from(byte - b'0'))
}

/// Days between the Unix epoch and a calendar date, after Howard Hinnant's
/// civil-date algorithm. UTC only, which is what a build date means.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 };
    let era = era / 400;
    let year_of_era = year - era * 400;
    let month_index = (month + 9) % 12;
    let day_of_year = (153 * month_index + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// Record what the installed build reported, so Cassette can say which build
/// it is running and how close it is to expiry.
pub fn record_build(
    app: &tauri::AppHandle,
    build: &BuildInfo,
    days_remaining: Option<i64>,
) -> Result<(), String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Cassette could not locate its settings folder: {error}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Cassette could not create its settings folder: {error}"))?;
    let read_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    let value = serde_json::json!({
        "version": build.version.clone(),
        "buildDate": build.build_date.clone(),
        "daysRemaining": days_remaining,
        "expired": days_remaining.map(|days| days < 0).unwrap_or(false),
        "readAtEpochSeconds": read_at,
        "raw": build.raw.clone(),
    });
    std::fs::write(dir.join(BUILD_RECORD_FILE), value.to_string())
        .map_err(|error| format!("Cassette could not record the Soloist build: {error}"))
}

/// Read back the last recorded build, or null when nothing has been recorded.
pub fn read_recorded_build(app: &tauri::AppHandle) -> Result<serde_json::Value, String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Cassette could not locate its settings folder: {error}"))?;
    let path = dir.join(BUILD_RECORD_FILE);
    if !path.exists() {
        return Ok(serde_json::Value::Null);
    }
    let text =
        std::fs::read_to_string(path).map_err(|error| format!("{BUILD_RECORD_ERROR}: {error}"))?;
    let recorded: serde_json::Value =
        serde_json::from_str(&text).map_err(|error| format!("{BUILD_RECORD_ERROR}: {error}"))?;
    if !recorded.is_object() {
        return Ok(serde_json::Value::Null);
    }
    Ok(refresh_build_record(recorded))
}

/// Recompute the days left from the recorded build date, so a record written
/// weeks ago cannot report a count that has gone stale.
fn refresh_build_record(mut recorded: serde_json::Value) -> serde_json::Value {
    let raw = recorded.get("buildDate");
    let date = raw.and_then(|value| value.as_str());
    let days = date.and_then(parse_build_date).map(|(year, month, day)| {
        days_from_civil(year, month, day) + BUILD_LIFETIME_DAYS - today_in_days()
    });
    recorded["daysRemaining"] = days.into();
    recorded["expired"] = days.map(|days| days < 0).unwrap_or(false).into();
    recorded
}

#[cfg(test)]
mod build_tests {
    use super::*;

    #[test]
    fn reads_the_version_and_build_date_from_documented_output() {
        let text = "Spotify Soloist 1.4.2\nbuild timestamp: 2026-11-20T09:31:44Z\nplatform: windows\narchitecture: x86_64\n";
        let build = parse_build_info(text);

        assert_eq!(build.version, "Spotify Soloist 1.4.2");
        assert_eq!(build.build_date.as_deref(), Some("2026-11-20"));
        assert!(build.raw.starts_with("Spotify Soloist 1.4.2"));
    }

    #[test]
    fn a_build_without_a_date_is_recorded_but_not_dated() {
        let build = parse_build_info("Spotify Soloist 1.4.2\n");

        assert_eq!(build.version, "Spotify Soloist 1.4.2");
        assert_eq!(build.build_date, None);
        assert_eq!(build.days_remaining(today_in_days()), None);
    }

    #[test]
    fn ignores_dates_that_are_not_build_dates() {
        let build = parse_build_info("released 2026-13-40 and 2026-11-20");

        assert_eq!(build.build_date.as_deref(), Some("2026-11-20"));
    }

    #[test]
    fn reads_a_build_stamp_however_spotify_writes_it() {
        let cases = [
            (
                "Spotify Soloist 1.4.2\nBuild: 2026-11-20T09:31:44Z\n",
                "2026-11-20",
            ),
            (
                "version 1.4.2\r\nbuild date: 2026/11/20\r\nplatform: windows\r\n",
                "2026-11-20",
            ),
            ("build 20261120\nplatform x86_64\n", "2026-11-20"),
            (
                "Spotify Soloist 1.4.2\nbuilt on 20 Nov 2026 09:31\n",
                "2026-11-20",
            ),
            (
                "Spotify Soloist 1.4.2\nbuild timestamp: Nov 20, 2026\n",
                "2026-11-20",
            ),
            ("Soloist 1.4.2\nbuild timestamp: 1795174304\n", "2026-11-20"),
        ];
        for (text, expected) in cases {
            assert_eq!(
                parse_build_info(text).build_date.as_deref(),
                Some(expected),
                "output was {text:?}"
            );
        }
    }

    #[test]
    fn reads_the_line_the_real_soloist_prints() {
        // Verbatim from soloist 2.1.1.16 on Windows. The stamp is in seconds.
        let text = "soloist 2.1.1.16 build 1798221707 (20261225) (gf827bc67b2) (windows/x86_64)\n";
        let build = parse_build_info(text);

        assert_eq!(build.build_date.as_deref(), Some("2026-12-25"));
        // The git hash starts with g and the platform says x86_64; neither is a date.
        assert_eq!(find_date_in_line("(gf827bc67b2) (windows/x86_64)"), None);
        // The real timestamp decodes to the day the archive was published.
        assert_eq!(civil_from_days(1_798_221_707 / 86_400), (2026, 12, 25));
    }

    #[test]
    fn a_ten_digit_stamp_is_seconds_not_milliseconds() {
        let build = parse_build_info("soloist 2.1.1.16 build 1798221707 (windows/x86_64)");

        assert_eq!(build.build_date.as_deref(), Some("2026-12-25"));
    }

    #[test]
    fn still_refuses_output_with_no_date_in_it() {
        for text in [
            "Spotify Soloist 1.4.2\nplatform: windows\narchitecture: x86_64\n",
            "Soloist\n",
            "build timestamp: tomorrow\n",
        ] {
            assert_eq!(
                parse_build_info(text).build_date,
                None,
                "output was {text:?}"
            );
        }
    }

    #[test]
    fn a_refusal_quotes_what_the_binary_said() {
        let build = parse_build_info("Spotify Soloist 1.4.2\nplatform: windows\n");

        let described = describe_output(&build);
        assert!(described.contains("Spotify Soloist 1.4.2"), "{described}");
        assert!(described.contains("platform: windows"), "{described}");
    }

    #[test]
    fn timestamp_days_convert_back_to_the_same_date() {
        assert_eq!(
            civil_from_days(days_from_civil(2026, 12, 27)),
            (2026, 12, 27)
        );
        assert_eq!(civil_from_days(0), (1970, 1, 1));
    }

    #[test]
    fn epoch_day_numbers_match_known_dates() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(2000, 3, 1), 11_017);
        assert_eq!(days_from_civil(2026, 12, 27), 20_814);
    }

    #[test]
    fn expiry_counts_ninety_days_from_the_build_date() {
        let build = parse_build_info("build timestamp: 2026-11-20T09:31:44Z");
        let build_day = days_from_civil(2026, 11, 20);

        assert_eq!(build.days_remaining(build_day), Some(90));
        assert_eq!(build.days_remaining(build_day + 89), Some(1));
        assert_eq!(build.days_remaining(build_day + 90), Some(0));
        assert_eq!(build.days_remaining(build_day + 95), Some(-5));
    }
}
