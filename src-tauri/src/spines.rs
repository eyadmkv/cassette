use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use reqwest::{Client, StatusCode, Url};
use serde_json::Value;

const MUSICBRAINZ_SEARCH: &str = "https://musicbrainz.org/ws/2/release/";
const COVER_ART_RELEASE: &str = "https://coverartarchive.org/release/";
const MUSICBRAINZ_INTERVAL: Duration = Duration::from_millis(1_100);
const MAX_RELEASE_CANDIDATES: usize = 10;
const COVER_ART_HOST: &str = "coverartarchive.org";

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

fn spine_url_from(caa: &Value) -> Option<String> {
    let images = caa["images"].as_array()?;
    for image in images {
        let has_spine = image["types"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .any(|kind| kind.eq_ignore_ascii_case("spine"));
        if !has_spine {
            continue;
        }
        let thumbnail = image["thumbnails"]["500"]
            .as_str()
            .or_else(|| image["thumbnails"]["1200"].as_str())
            .or_else(|| image["thumbnails"]["250"].as_str());
        let candidate = thumbnail.or_else(|| image["image"].as_str());
        if let Some(url) = candidate.and_then(secure_cover_url) {
            return Some(url);
        }
    }
    None
}

async fn json_response(response: reqwest::Response, service: &str) -> Result<Value, String> {
    let status = response.status();
    if !status.is_success() {
        return Err(format!("{service} returned HTTP {status}."));
    }
    response
        .json::<Value>()
        .await
        .map_err(|_| format!("{service} returned invalid JSON."))
}

pub async fn lookup(title: &str, artist: &str) -> Result<Option<String>, String> {
    if title.trim().is_empty() || artist.trim().is_empty() {
        return Ok(None);
    }

    let client = Client::builder()
        .user_agent(user_agent())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Cassette could not prepare its MusicBrainz request.".to_string())?;

    wait_for_musicbrainz_slot().await;
    let url = format!(
        "{MUSICBRAINZ_SEARCH}?query={}&fmt=json&limit={MAX_RELEASE_CANDIDATES}",
        form_url_encode(&release_query(title, artist))
    );
    let musicbrainz = client
        .get(url)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| "Cassette could not reach MusicBrainz.".to_string())?;
    let search = json_response(musicbrainz, "MusicBrainz").await?;
    let releases = search["releases"].as_array().cloned().unwrap_or_default();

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
        let caa = client
            .get(format!("{COVER_ART_RELEASE}{id}"))
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|_| "Cassette could not reach the Cover Art Archive.".to_string())?;
        if caa.status() == StatusCode::NOT_FOUND {
            continue;
        }
        let metadata = json_response(caa, "Cover Art Archive").await?;
        if let Some(url) = spine_url_from(&metadata) {
            return Ok(Some(url));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
    fn selects_spine_not_tray_or_front_and_prefers_a_thumbnail() {
        let metadata = json!({
            "images": [
                { "types": ["Front"], "image": "https://coverartarchive.org/front.jpg" },
                { "types": ["Tray"], "image": "https://coverartarchive.org/tray.jpg" },
                {
                    "types": ["Back", "Spine"],
                    "image": "https://coverartarchive.org/back-spine.jpg",
                    "thumbnails": { "500": "https://coverartarchive.org/back-spine-500.jpg" }
                }
            ]
        });
        assert_eq!(
            spine_url_from(&metadata).as_deref(),
            Some("https://coverartarchive.org/back-spine-500.jpg")
        );
    }

    #[test]
    fn an_archive_without_a_spine_is_a_miss() {
        let metadata = json!({
            "images": [
                { "types": ["Front"], "image": "https://coverartarchive.org/front.jpg" },
                { "types": ["Tray"], "image": "https://coverartarchive.org/tray.jpg" }
            ]
        });
        assert_eq!(spine_url_from(&metadata), None);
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
