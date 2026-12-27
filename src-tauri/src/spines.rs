use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use reqwest::{Client, StatusCode, Url};
use serde_json::{json, Value};

const MUSICBRAINZ_SEARCH: &str = "https://musicbrainz.org/ws/2/release/";
const COVER_ART_RELEASE: &str = "https://coverartarchive.org/release/";
const MUSICBRAINZ_INTERVAL: Duration = Duration::from_millis(1_100);
const MAX_RELEASE_CANDIDATES: usize = 10;
const COVER_ART_HOST: &str = "coverartarchive.org";
/// Retries after the first attempt for a 429 or 5xx. Then the lookup gives up.
const MAX_RETRIES: u32 = 2;
/// The first wait when there is no Retry-After. It doubles on the next retry.
const BACKOFF: Duration = Duration::from_secs(2);
/// A longer Retry-After is not waited out here. It is returned to the caller,
/// which sends nothing until it has passed.
const MAX_INLINE_WAIT: Duration = Duration::from_secs(10);
/// The least the caller is told to wait once the retries are spent.
const DEFAULT_COOLDOWN: Duration = Duration::from_secs(60);
/// The longest Retry-After believed, so one bad header cannot park lookups for days.
const MAX_COOLDOWN: Duration = Duration::from_secs(60 * 60);
const MAX_CANDIDATES: usize = 6;

/// A Spine or Back image. Its shape is only known once its size has been read.
#[derive(Debug, PartialEq)]
pub struct Candidate {
    url: String,
    types: Vec<String>,
}

#[derive(Debug)]

pub struct LookupError {
    message: String,
    /// Set for 429 and 5xx: nothing should be sent again before this has passed.
    retry_after_ms: Option<u64>,
}

impl Candidate {
    pub fn to_json(&self) -> Value {
        json!({ "url": self.url, "types": self.types })
    }
}

impl LookupError {
    pub fn to_json(&self) -> Value {
        json!({ "message": self.message, "retryAfterMs": self.retry_after_ms })
    }

    fn plain(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            retry_after_ms: None,
        }
    }
}

fn user_agent() -> String {
    format!(
        "Cassette/{} (https://github.com/eyadmkv/cassette/issues)",
        env!("CARGO_PKG_VERSION")
    )
}

/// Reserve a process-wide MusicBrainz slot. The mutex is released before sleeping
/// or doing network I/O, so concurrent commands cannot block one another's runtime
/// worker threads while they wait.
fn reserve_musicbrainz_slot() -> Duration {
    static NEXT_SLOT: OnceLock<Mutex<Instant>> = OnceLock::new();
    let next_slot = NEXT_SLOT.get_or_init(|| Mutex::new(Instant::now()));
    let now = Instant::now();
    let scheduled = {
        let mut next = next_slot.lock().unwrap_or_else(|error| error.into_inner());
        let scheduled = (*next).max(now);
        *next = scheduled + MUSICBRAINZ_INTERVAL;
        scheduled
    };
    scheduled.saturating_duration_since(now)
}

async fn wait_for_musicbrainz_slot() {
    let delay = reserve_musicbrainz_slot();
    if !delay.is_zero() {
        tokio::time::sleep(delay).await;
    }
}

fn normalize(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .map(|character| {
            if character.is_alphanumeric() {
                character
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn lucene_phrase(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for character in value.chars() {
        if matches!(
            character,
            '+' | '-'
                | '&'
                | '|'
                | '!'
                | '('
                | ')'
                | '{'
                | '}'
                | '['
                | ']'
                | '^'
                | '"'
                | '~'
                | '*'
                | '?'
                | ':'
                | '\\'
                | '/'
        ) {
            escaped.push('\\');
        }
        escaped.push(character);
    }
    format!("\"{escaped}\"")
}

fn release_query(title: &str, artist: &str) -> String {
    format!(
        "release:{} AND artist:{}",
        lucene_phrase(title),
        lucene_phrase(artist)
    )
}

fn form_url_encode(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char);
            }
            b' ' => encoded.push('+'),
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

fn artist_credit(release: &Value) -> String {
    release["artist-credit"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .map(|entry| {
            let name = entry
                .get("name")
                .and_then(Value::as_str)
                .or_else(|| {
                    entry
                        .get("artist")
                        .and_then(|artist| artist["name"].as_str())
                })
                .unwrap_or_default();
            let join = entry
                .get("joinphrase")
                .and_then(Value::as_str)
                .unwrap_or_default();
            format!("{name}{join}")
        })
        .collect::<String>()
}

fn contains_artist_credit(credit: &str, requested_artist: &str) -> bool {
    let credit = normalize(credit);
    let requested = normalize(requested_artist);
    if credit.is_empty() || requested.is_empty() {
        return false;
    }
    if credit == requested {
        return true;
    }
    let credit_words: Vec<_> = credit.split_whitespace().collect();

    let requested_words: Vec<_> = requested.split_whitespace().collect();
    credit_words
        .windows(requested_words.len())
        .any(|window| window == requested_words.as_slice())
}

fn release_matches(release: &Value, title: &str, artist: &str) -> bool {
    release["title"].as_str().is_some_and(|candidate| {
        normalize(candidate) == normalize(title)
            && contains_artist_credit(&artist_credit(release), artist)
    })
}

fn valid_musicbrainz_id(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}

fn secure_cover_url(raw: &str) -> Option<String> {
    let mut url = Url::parse(raw).ok()?;
    if url.scheme() == "http" {
        url.set_scheme("https").ok()?;
    }
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    if host != COVER_ART_HOST && host != "archive.org" && !host.ends_with(".archive.org") {
        return None;
    }
    Some(url.to_string())
}

/// The Spine and Back images of one release, Spine first.
fn candidates_from(caa: &Value) -> Vec<Candidate> {
    let mut candidates: Vec<Candidate> = caa["images"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|image| {
            let types: Vec<String> = image["types"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_ascii_lowercase)
                .collect();
            if !types.iter().any(|kind| kind == "spine" || kind == "back") {
                return None;
            }
            // The large thumbnail: an edge cut from a 500px wrap is about 20px wide.
            let url = image["thumbnails"]["1200"]
                .as_str()
                .or_else(|| image["thumbnails"]["500"].as_str())
                .or_else(|| image["image"].as_str())
                .and_then(secure_cover_url)?;
            Some(Candidate { url, types })
        })
        .collect();
    candidates.sort_by_key(|candidate| !has_spine(candidate));
    candidates
}

fn has_spine(candidate: &Candidate) -> bool {
    candidate.types.iter().any(|kind| kind == "spine")
}

fn retryable(status: StatusCode) -> bool {
    status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error()
}

/// Seconds since 1970 for an HTTP date such as `Sun, 06 Nov 1994 08:49:37 GMT`.
fn http_date_seconds(raw: &str) -> Option<u64> {
    let mut parts = raw.split_once(", ")?.1.split(' ');
    let day: u64 = parts.next()?.parse().ok()?;
    let month = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]
    .iter()
    .position(|name| Some(*name) == parts.clone().next())? as u64
        + 1;
    parts.next();
    let year: u64 = parts.next()?.parse().ok()?;
    let mut clock = parts.next()?.split(':').map(str::parse::<u64>);

    let (hour, minute, second) = (
        clock.next()?.ok()?,
        clock.next()?.ok()?,
        clock.next()?.ok()?,
    );
    if !(1970..=9999).contains(&year) || !(1..=31).contains(&day) {
        return None;
    }
    // Count from March so the leap day falls at the end of the year.
    let year = if month <= 2 { year - 1 } else { year };
    let of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let days = year * 365 + year / 4 - year / 100 + year / 400 + of_year - 719_468;
    Some(days * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Retry-After as a wait: delta seconds or an HTTP date.
fn retry_after(raw: Option<&str>, now: SystemTime) -> Option<Duration> {
    let raw = raw?.trim();
    let wait = match raw.parse::<u64>() {
        Ok(seconds) => Duration::from_secs(seconds),
        Err(_) => {
            let now = now.duration_since(UNIX_EPOCH).ok()?.as_secs();
            Duration::from_secs(http_date_seconds(raw)?.saturating_sub(now))
        }
    };
    Some(wait.min(MAX_COOLDOWN))
}

/// How long to wait before retry number `retry` (from 0), or None to give up.
fn retry_delay(retry: u32, asked: Option<Duration>) -> Option<Duration> {
    if retry >= MAX_RETRIES {
        return None;
    }
    let delay = asked.unwrap_or(BACKOFF * 2u32.pow(retry));
    (delay <= MAX_INLINE_WAIT).then_some(delay)
}

/// GET a JSON document. `Ok(None)` is a 404. `paced` requests take a
/// MusicBrainz slot on every attempt, retries included.
async fn get_json(
    client: &Client,
    url: &str,
    service: &str,
    paced: bool,
) -> Result<Option<Value>, LookupError> {
    let mut retry = 0;
    loop {
        if paced {
            wait_for_musicbrainz_slot().await;
        }
        let response = client
            .get(url)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|_| LookupError::plain(format!("Cassette could not reach {service}.")))?;
        let status = response.status();
        if status == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if status.is_success() {
            return response
                .json::<Value>()
                .await
                .map(Some)
                .map_err(|_| LookupError::plain(format!("{service} returned invalid JSON.")));
        }
        let message = format!("{service} returned HTTP {status}.");
        if !retryable(status) {
            return Err(LookupError::plain(message));
        }
        let header = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok());
        let asked = retry_after(header, SystemTime::now());
        let Some(delay) = retry_delay(retry, asked) else {
            return Err(LookupError {
                message,
                // Never sooner than Retry-After, and never so soon that the next
                // albums in the queue keep knocking on a service that is down.
                retry_after_ms: Some(
                    asked
                        .map_or(DEFAULT_COOLDOWN, |wait| wait.max(DEFAULT_COOLDOWN))
                        .as_millis() as u64,
                ),
            });
        };
        tokio::time::sleep(delay).await;
        retry += 1;
    }
}

/// Candidate spine images for an album. An empty list means the archive has none.
pub async fn lookup(title: &str, artist: &str) -> Result<Vec<Candidate>, LookupError> {
    if title.trim().is_empty() || artist.trim().is_empty() {
        return Ok(Vec::new());
    }

    let client = Client::builder()
        .user_agent(user_agent())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| LookupError::plain("Cassette could not prepare its MusicBrainz request."))?;

    let url = format!(
        "{MUSICBRAINZ_SEARCH}?query={}&fmt=json&limit={MAX_RELEASE_CANDIDATES}",
        form_url_encode(&release_query(title, artist))
    );
    let search = get_json(&client, &url, "MusicBrainz", true)
        .await?
        .ok_or_else(|| LookupError::plain("MusicBrainz search was not found."))?;
    let releases = search["releases"].as_array().cloned().unwrap_or_default();

    let mut found = Vec::new();
    for release in releases
        .iter()
        .filter(|release| release_matches(release, title, artist))
    {
        let Some(id) = release["id"].as_str() else {
            continue;
        };
        // MusicBrainz owns this UUID. Validate it before building the CAA path.
        if !valid_musicbrainz_id(id) {
            continue;
        }
        let url = format!("{COVER_ART_RELEASE}{id}");

        match get_json(&client, &url, "the Cover Art Archive", false).await {
            Ok(Some(metadata)) => found.extend(candidates_from(&metadata)),
            Ok(None) => {}
            // Keep what earlier releases gave; only an empty hand is a failure.
            Err(error) if found.is_empty() => return Err(error),
            Err(_) => break,
        }
        if found.iter().any(has_spine) || found.len() >= MAX_CANDIDATES {
            break;
        }
    }
    found.truncate(MAX_CANDIDATES);
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[test]
    fn form_encoding_is_utf8_safe_and_does_not_change_query_terms() {
        assert_eq!(form_url_encode("A & Café"), "A+%26+Caf%C3%A9");
    }

    #[test]
    fn release_search_is_a_quoted_title_and_artist_query() {
        assert_eq!(
            release_query("A+B", "Artist (Live)"),
            "release:\"A\\+B\" AND artist:\"Artist \\(Live\\)\""
        );
    }

    #[test]
    fn matching_requires_the_requested_title_and_artist_credit() {
        let exact = json!({
            "title": "Abbey Road",
            "artist-credit": [{ "name": "The Beatles", "joinphrase": "" }]
        });
        let joined = json!({
            "title": "Abbey Road",
            "artist-credit": [
                { "name": "The Beatles", "joinphrase": " feat. " },
                { "name": "Guest Artist", "joinphrase": "" }
            ]
        });
        let wrong_title = json!({
            "title": "Abbey Road (Remastered)",
            "artist-credit": [{ "name": "The Beatles", "joinphrase": "" }]
        });
        let wrong_artist = json!({
            "title": "Abbey Road",
            "artist-credit": [{ "name": "Beatles Tribute", "joinphrase": "" }]
        });

        assert!(release_matches(&exact, "Abbey Road", "The Beatles"));
        assert!(release_matches(&joined, "Abbey Road", "The Beatles"));
        assert!(!release_matches(&wrong_title, "Abbey Road", "The Beatles"));
        assert!(!release_matches(&wrong_artist, "Abbey Road", "The Beatles"));
    }

    #[test]
    fn accepts_only_a_standard_musicbrainz_uuid() {
        assert!(valid_musicbrainz_id("12345678-1234-1234-1234-123456789abc"));
        assert!(!valid_musicbrainz_id(
            "12345678-1234-1234-1234-123456789abz"
        ));
        assert!(!valid_musicbrainz_id("----1234-1234-1234-123456789abc"));
    }

    #[test]
    fn collects_spine_and_back_images_spine_first() {
        let metadata = json!({
            "images": [
                { "types": ["Front"], "image": "https://coverartarchive.org/front.jpg" },
                { "types": ["Back"], "image": "https://coverartarchive.org/back.jpg" },
                {
                    "types": ["Spine"],
                    "image": "https://coverartarchive.org/spine.jpg",
                    "thumbnails": {
                        "500": "https://coverartarchive.org/spine-500.jpg",
                        "1200": "https://coverartarchive.org/spine-1200.jpg"
                    }
                }
            ]
        });
        let urls: Vec<_> = candidates_from(&metadata)
            .into_iter()
            .map(|candidate| candidate.url)
            .collect();
        assert_eq!(
            urls,
            [
                "https://coverartarchive.org/spine-1200.jpg",
                "https://coverartarchive.org/back.jpg"
            ]
        );
    }

    #[test]
    fn an_archive_with_neither_spine_nor_back_is_a_miss() {
        let metadata = json!({
            "images": [
                { "types": ["Front"], "image": "https://coverartarchive.org/front.jpg" },
                { "types": ["Tray"], "image": "https://coverartarchive.org/tray.jpg" }
            ]
        });
        assert!(candidates_from(&metadata).is_empty());
    }

    /// A local server that always gives `reply`, and a count of what reached it.
    fn always(reply: &'static str) -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let hits = Arc::new(AtomicUsize::new(0));
        let counter = Arc::clone(&hits);
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                counter.fetch_add(1, Ordering::SeqCst);
                let _ = stream.read(&mut [0; 2048]);
                let _ = stream.write_all(reply.as_bytes());
            }
        });
        (url, hits)
    }

    fn fetch(url: &str) -> Result<Option<Value>, LookupError> {
        let client = Client::builder().no_proxy().build().unwrap();
        tauri::async_runtime::block_on(get_json(&client, url, "the archive", false))
    }

    #[test]
    fn a_service_that_keeps_answering_503_gets_three_requests() {
        let (url, hits) = always(
            "HTTP/1.1 503 Service Unavailable\r\nRetry-After: 0\r\n\
             Content-Length: 0\r\nConnection: close\r\n\r\n",
        );
        let error = fetch(&url).unwrap_err();
        assert_eq!(hits.load(Ordering::SeqCst), 3);
        assert_eq!(error.retry_after_ms, Some(60_000));
    }

    #[test]
    fn a_long_retry_after_is_returned_without_retrying() {
        let (url, hits) = always(
            "HTTP/1.1 429 Too Many Requests\r\nRetry-After: 120\r\n\
             Content-Length: 0\r\nConnection: close\r\n\r\n",
        );
        assert_eq!(fetch(&url).unwrap_err().retry_after_ms, Some(120_000));
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn retries_429_and_5xx_only_and_at_most_twice() {
        for code in [429, 500, 502, 503, 504] {
            assert!(retryable(StatusCode::from_u16(code).unwrap()));
        }

        for code in [400, 401, 403, 404] {
            assert!(!retryable(StatusCode::from_u16(code).unwrap()));
        }
        assert_eq!(retry_delay(0, None), Some(Duration::from_secs(2)));
        assert_eq!(retry_delay(1, None), Some(Duration::from_secs(4)));
        assert_eq!(retry_delay(2, None), None);
    }

    #[test]
    fn honours_retry_after_and_never_retries_sooner() {
        let five = Some(Duration::from_secs(5));
        assert_eq!(retry_delay(0, five), five);
        assert_eq!(retry_delay(0, Some(Duration::from_secs(120))), None);

        let now = UNIX_EPOCH + Duration::from_secs(784_111_747);
        assert_eq!(
            retry_after(Some("120"), now),
            Some(Duration::from_secs(120))
        );
        assert_eq!(
            retry_after(Some("Sun, 06 Nov 1994 08:49:37 GMT"), now),
            Some(Duration::from_secs(30))
        );
        assert_eq!(retry_after(Some("999999"), now), Some(MAX_COOLDOWN));
        assert_eq!(retry_after(Some("soon"), now), None);
        assert_eq!(retry_after(None, now), None);
        assert_eq!(
            http_date_seconds("Thu, 29 Feb 2024 00:00:00 GMT"),
            Some(1_709_164_800)
        );
    }

    #[test]
    fn artwork_urls_are_upgraded_to_https_and_restricted_to_caa_hosts() {
        assert_eq!(
            secure_cover_url("http://s3.us.archive.org/release/spine.jpg").as_deref(),
            Some("https://s3.us.archive.org/release/spine.jpg")
        );
        assert_eq!(secure_cover_url("https://evil.example/spine.jpg"), None);
        assert_eq!(
            secure_cover_url("https://coverartarchive.org/spine.jpg?target=evil"),
            None
        );
        assert_eq!(
            secure_cover_url("https://coverartarchive.org:8443/spine.jpg"),
            None
        );
        assert_eq!(
            secure_cover_url("https://coverartarchive.org/spine.jpg").as_deref(),
            Some("https://coverartarchive.org/spine.jpg")
        );
    }
}
