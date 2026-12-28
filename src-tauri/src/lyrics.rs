use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::time::Duration;

const USER_AGENT: &str = "Cassette/0.2.2 (https://github.com/eyadmkv/cassette; 108591924+eyadmkv@users.noreply.github.com)";
const PROVIDER_TIMEOUT: Duration = Duration::from_secs(3);
// LRCLIB holds most of the library, so a timeout there is the costly miss. The
// budget for the whole walk lives with the walk, in src/lib/lyrics/provider.ts.
const LRCLIB_TIMEOUT: Duration = Duration::from_secs(6);
// How much closer in duration a plain LRCLIB record must be to beat a synced one.
const SYNCED_PREFERENCE_SECONDS: f64 = 2.0;

#[derive(Clone, Debug)]
pub struct TrackQuery<'a> {
    pub title: &'a str,
    pub artist: &'a str,
    /// The first name in the source's artist list. `artist` is that list joined
    /// with commas, which cannot be split again when a name contains one.
    pub primary_artist: Option<&'a str>,
    pub album: &'a str,
    pub duration_seconds: f64,
    pub isrc: Option<&'a str>,
}

fn provider_timeout(provider: &str) -> Duration {
    if provider == "LRCLIB" {
        LRCLIB_TIMEOUT
    } else {
        PROVIDER_TIMEOUT
    }
}

fn client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .user_agent(USER_AGENT)
        .timeout(timeout)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("Could not create lyrics client: {error}"))
}

fn url(base: &str, params: &[(&str, String)]) -> Result<Url, String> {
    let mut url = Url::parse(base).map_err(|error| format!("Invalid lyrics endpoint: {error}"))?;
    url.query_pairs_mut()
        .extend_pairs(params.iter().map(|(key, value)| (*key, value.as_str())));
    Ok(url)
}

async fn get_json(client: &Client, endpoint: Url) -> Result<Option<Value>, String> {
    let response = client
        .get(endpoint)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Ok(None);
    }
    response
        .json::<Value>()
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

async fn get_text(client: &Client, endpoint: Url) -> Result<Option<String>, String> {
    let response = client
        .get(endpoint)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Ok(None);
    }
    response
        .text()
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

fn norm(value: &str) -> String {
    let words = value
        .chars()
        .flat_map(char::to_lowercase)
        .map(|ch| if ch.is_alphanumeric() { ch } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    // "?" and "!!!" are real names. Reducing them to nothing would make every
    // such name equal to every other.
    if words.is_empty() {
        value.trim().to_lowercase()
    } else {
        words
    }
}

fn strip_feature_segment(value: &str) -> &str {
    let lower = value.to_ascii_lowercase();
    [" feat.", " feat ", " ft.", " ft ", " featuring "]
        .iter()
        .filter_map(|marker| lower.find(marker))
        .min()
        .map_or(value, |index| &value[..index])
        .trim()
}

fn is_feature_credit(value: &str) -> bool {
    let lower = value.trim().to_ascii_lowercase();
    ["feat.", "feat ", "ft.", "ft ", "featuring "]
        .iter()
        .any(|marker| lower.starts_with(marker))
}

fn is_year(word: &str) -> bool {
    word.len() == 4
        && (word.starts_with("19") || word.starts_with("20"))
        && word.bytes().all(|byte| byte.is_ascii_digit())
}

/// Whether a whole bracket or dash suffix describes a release of a song. A
/// leading keyword is not enough: "Live and Let Die" and "Mono No Aware" are names.
fn is_version_suffix(value: &str) -> bool {
    let normalized = norm(value);
    let mut words: Vec<&str> = normalized.split(' ').collect();
    if words.first().is_some_and(|word| is_year(word)) {
        words.remove(0);
    }
    if matches!(words.first(), Some(&("digital" | "digitally"))) {
        words.remove(0);
    }
    let tail = |rest: &[&str]| match rest {
        [] => true,
        [word] => is_year(word) || matches!(*word, "version" | "mix"),
        _ => false,
    };
    match words.as_slice() {
        ["remaster" | "remastered", ..] => true,
        ["live", "at" | "from" | "in", ..] => true,
        ["live" | "mono" | "stereo" | "edit", rest @ ..] => tail(rest),
        ["radio", "edit", rest @ ..] => tail(rest),
        ["single" | "album", "version"] => true,
        _ => false,
    }
}

/// Byte offset of a trailing "(...)", "[...]" or " - ..." that says nothing
/// about which song this is.
fn removable_suffix(title: &str) -> Option<usize> {
    for (open, close) in [('(', ')'), ('[', ']')] {
        if let Some(body) = title.strip_suffix(close) {
            let start = body.rfind(open)?;
            let inside = body[start + 1..].trim();
            return (is_year(inside) || is_feature_credit(inside) || is_version_suffix(inside))
                .then_some(start);
        }
    }
    let start = title.rfind(" - ")?;
    let suffix = &title[start + 3..];
    (is_version_suffix(suffix) || is_feature_credit(suffix)).then_some(start)
}

/// The title without version and feature text, still spelled as the source had it.
fn strip_title(value: &str) -> String {
    let mut title = value.trim().to_string();
    // A feature credit can sit ahead of another suffix: "Song (feat. X) - Live at Y".
    for (open, close) in [('(', ')'), ('[', ']')] {
        if let Some(start) = title.find(open) {
            if let Some(length) = title[start..].find(close) {
                let end = start + length;
                if start > 0 && is_feature_credit(&title[start + 1..end]) {
                    title.replace_range(start..=end, "");
                    title = title.trim().replace("  ", " ");
                }
            }
        }
    }
    while let Some(start) = removable_suffix(&title) {
        let head = title[..start].trim_end().len();
        if head == 0 {
            break;
        }
        title.truncate(head);
    }
    // Only the dotted form counts outside brackets: "6 ft Under" and "A Feat of
    // Strength" are names. Text after a later separator is never discarded.
    let lower = title.to_ascii_lowercase();
    if let Some(start) = [" feat. ", " featuring "]
        .iter()
        .filter_map(|marker| lower.find(marker))
        .min()
    {
        if !title[start..].contains(['(', '[']) && !title[start..].contains(" - ") {
            title.truncate(start);
        }
    }
    title
}

fn core_title(value: &str) -> String {
    norm(&strip_title(value))
}

/// The credit to search for: the source's own first artist when it gave a list,
/// otherwise everything before the first comma.
fn first_artist<'a>(artist: &'a str, primary: Option<&'a str>) -> &'a str {
    primary
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| {
            let credits = strip_feature_segment(artist);
            credits.split(',').next().unwrap_or(credits).trim()
        })
}

fn artist_matches(query: &TrackQuery<'_>, found: &str) -> bool {
    let found = strip_feature_segment(found);
    let Some(primary) = query
        .primary_artist
        .map(str::trim)
        .filter(|p| !p.is_empty())
    else {
        return norm(first_artist(found, None)) == norm(first_artist(query.artist, None));
    };
    // The whole credit, the first artist alone, or the first artist followed by others.
    norm(found) == norm(primary)
        || norm(found) == norm(query.artist)
        || found
            .to_lowercase()
            .strip_prefix(&primary.to_lowercase())
            .is_some_and(|rest| rest.trim_start().starts_with(','))
}

fn candidate_score(query: &TrackQuery<'_>, candidate: &Value, duration_keys: &[&str]) -> (u8, f64) {
    let isrc = match (query.isrc, text(candidate, &["isrc", "ISRC"])) {
        (Some(wanted), Some(found)) if wanted.trim().eq_ignore_ascii_case(found.trim()) => 0,
        _ => 1,
    };
    let duration_delta = number(candidate, duration_keys)
        .map(|duration| (duration - query.duration_seconds).abs())
        .unwrap_or(f64::MAX);
    (isrc, duration_delta)
}

fn text<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|key| {
        value
            .get(*key)
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
    })
}

fn number(value: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter().find_map(|key| {
        value
            .get(*key)
            .and_then(|v| v.as_f64().or_else(|| v.as_str()?.parse().ok()))
    })
}

fn isrc_matches(query: &TrackQuery<'_>, candidate: &Value) -> bool {
    match (query.isrc, text(candidate, &["isrc", "ISRC"])) {
        (Some(wanted), Some(found)) => wanted.trim().eq_ignore_ascii_case(found.trim()),
        _ => true,
    }
}

fn candidate_matches(
    query: &TrackQuery<'_>,
    candidate: &Value,
    title_keys: &[&str],
    artist_keys: &[&str],
    _duration_keys: &[&str],
) -> bool {
    let Some(title) = text(candidate, title_keys) else {
        return false;
    };
    let Some(artist) = text(candidate, artist_keys) else {
        return false;
    };
    core_title(title) == core_title(query.title)
        && artist_matches(query, artist)
        && isrc_matches(query, candidate)
}

fn result(
    source: &str,
    href: &str,
    format: &str,
    lyrics: String,
    metadata: &Value,
    key_names: (&[&str], &[&str], &[&str]),
) -> Value {
    let (title_keys, artist_keys, duration_keys) = key_names;
    json!({
        "source": source,
        "sourceHref": href,
        "format": format,
        "lyrics": lyrics,
        "title": text(metadata, title_keys),
        "artist": text(metadata, artist_keys),
        "durationSeconds": number(metadata, duration_keys),
        "isrc": text(metadata, &["isrc", "ISRC"]),
        "submitterName": text(metadata, &["submitterName", "submitter_display_name", "displayName"]),
        "submitterHref": text(metadata, &["submitterHref", "submitter_url"]),
        "videoId": text(metadata, &["videoId"]),
    })
}

fn title_artist_query(query: &TrackQuery<'_>) -> String {
    format!("{} {}", query.title, query.artist)
}

async fn lrc_red(client: &Client, q: &TrackQuery<'_>) -> Result<Option<Value>, String> {
    let endpoint = url(
        "https://lrc.red/search.json",
        &[("q", title_artist_query(q))],
    )?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    let Some(hits) = body.get("hits").and_then(Value::as_array) else {
        return Ok(None);
    };
    let Some(hit) = hits
        .iter()
        .filter(|hit| candidate_matches(q, hit, &["title"], &["artist"], &["duration"]))
        .min_by(|left, right| {
            candidate_score(q, left, &["duration"])
                .partial_cmp(&candidate_score(q, right, &["duration"]))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
    else {
        return Ok(None);
    };
    let Some(isrc) = text(hit, &["isrc"]).filter(|value| {
        value.len() >= 8
            && value.len() <= 16
            && value.bytes().all(|byte| byte.is_ascii_alphanumeric())
    }) else {
        return Ok(None);
    };
    let endpoint =
        Url::parse(&format!("https://lrc.red/s/{isrc}.lrc")).map_err(|error| error.to_string())?;
    let Some(lyrics) = get_text(client, endpoint).await? else {
        return Ok(None);
    };
    if lyrics.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some(result(
        "lrc.red",
        &format!("https://lrc.red/s/{isrc}"),
        "lrc",
        lyrics,
        hit,
        (&["title"], &["artist"], &["duration"]),
    )))
}

async fn bini(client: &Client, q: &TrackQuery<'_>) -> Result<Option<Value>, String> {
    let params = if let Some(isrc) = q.isrc {
        vec![("isrc", isrc.to_string())]
    } else {
        vec![
            ("track", q.title.to_string()),
            ("artist", q.artist.to_string()),
            ("duration", q.duration_seconds.round().to_string()),
            ("album", q.album.to_string()),
        ]
    };
    let endpoint = url("https://lyrics-api.binimum.org/", &params)?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    let Some(results) = body.get("results").and_then(Value::as_array) else {
        return Ok(None);
    };
    let Some(hit) = results
        .iter()
        .filter(|hit| candidate_matches(q, hit, &["track_name"], &["artist_name"], &["duration"]))
        .min_by(|left, right| {
            candidate_score(q, left, &["duration"])
                .partial_cmp(&candidate_score(q, right, &["duration"]))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
    else {
        return Ok(None);
    };
    let Some(lyrics_url) = text(hit, &["lyricsUrl"]) else {
        return Ok(None);
    };
    let parsed = Url::parse(lyrics_url).map_err(|error| error.to_string())?;
    let host = parsed.host_str().unwrap_or_default();
    let path = parsed.path();
    let is_lrc_red = host == "lrc.red" && path.starts_with("/s/") && path.ends_with(".ttml");
    let is_bini_storage = host == "lyrics-storage.binimum.org";
    if parsed.scheme() != "https" || !(is_lrc_red || is_bini_storage) {
        return Ok(None);
    }
    let format = if path.ends_with(".lrc") {
        "lrc"
    } else {
        "ttml"
    };
    let href = if is_lrc_red {
        parsed.to_string()
    } else {
        "https://lyrics.binimum.org/developers".to_string()
    };
    let Some(lyrics) = get_text(client, parsed).await? else {
        return Ok(None);
    };
    if lyrics.trim().is_empty() {
        return Ok(None);
    }
    let actual_source = if is_lrc_red { "lrc.red" } else { "BiniLyrics" };
    Ok(Some(result(
        actual_source,
        &href,
        format,
        lyrics,
        hit,
        (&["track_name"], &["artist_name"], &["duration"]),
    )))
}

/// Apple's TTML carries timed lines and no title or artist, so a document is judged on what
/// it does have: a timed element with words in it.
fn has_timed_lyrics(xml: &str) -> bool {
    fn has_text(fragment: &str) -> bool {
        let mut text = String::new();
        let mut in_tag = false;
        for ch in fragment.chars() {
            match ch {
                '<' => in_tag = true,
                '>' => in_tag = false,
                other if !in_tag => text.push(other),
                _ => {}
            }
        }
        !text.trim().is_empty()
    }
    let mut rest = xml;
    while let Some(index) = rest.find('<') {
        let candidate = &rest[index..];
        let head_end = candidate.find('>').unwrap_or(candidate.len());
        let head = &candidate[..head_end];
        let timed_line =
            (head.starts_with("<p") || head.starts_with("<span")) && head.contains("begin=");
        if timed_line {
            let closing = if head.starts_with("<span") {
                "</span>"
            } else {
                "</p>"
            };
            if let Some(end) = candidate.find(closing) {
                if has_text(&candidate[head_end + 1..end]) {
                    return true;
                }
            }
        }
        rest = &candidate[1..];
    }
    false
}

/// The last moment the document times, which is how long the audio it was made from runs.
fn ttml_duration_seconds(xml: &str) -> Option<f64> {
    fn parse(value: &str) -> Option<f64> {
        let value = value.trim();
        if let Some(rest) = value.strip_suffix("ms") {
            return rest.trim().parse::<f64>().ok().map(|ms| ms / 1000.0);
        }
        if let Some(rest) = value.strip_suffix('s') {
            return rest.trim().parse::<f64>().ok();
        }
        let parts: Vec<&str> = value.split(':').collect();
        match parts.as_slice() {
            [minutes, seconds] => {
                Some(minutes.parse::<f64>().ok()? * 60.0 + seconds.parse::<f64>().ok()?)
            }
            [hours, minutes, seconds] => Some(
                hours.parse::<f64>().ok()? * 3600.0
                    + minutes.parse::<f64>().ok()? * 60.0
                    + seconds.parse::<f64>().ok()?,
            ),
            _ => None,
        }
    }

    let mut longest: Option<f64> = None;
    let mut rest = xml;
    while let Some(index) = rest.find("end=\"") {
        let after = &rest[index + 5..];
        let Some(close) = after.find('"') else {
            break;
        };
        if let Some(seconds) = parse(&after[..close]) {
            if longest.is_none_or(|current| seconds > current) {
                longest = Some(seconds);
            }
        }
        rest = &after[close..];
    }
    longest
}

/// Whether a TTML document belongs to this track. A document that names itself still has to
/// name this track; Apple's TTML names nothing, so it is accepted on its timed lines and no
/// metadata is claimed for it.
fn ttml_match(q: &TrackQuery<'_>, metadata: &Value, lyrics: &str) -> Option<Value> {
    match (
        metadata.get("title").and_then(Value::as_str),
        metadata.get("artist").and_then(Value::as_str),
    ) {
        (Some(title), Some(artist)) => {
            let check =
                json!({"title": title, "artist": artist, "duration": metadata.get("duration")});
            candidate_matches(q, &check, &["title"], &["artist"], &["duration"]).then_some(check)
        }
        // Apple's TTML names nothing, so it is accepted on its timed lines and on its own
        // duration, which the caller compares with the track. Without a duration it is not
        // accepted at all: there would be nothing to check it against.
        _ if has_timed_lyrics(lyrics) => {
            ttml_duration_seconds(lyrics).map(|duration| json!({ "duration": duration }))
        }
        _ => None,
    }
}

async fn better_lyrics(
    client: &Client,
    q: &TrackQuery<'_>,
    portato: bool,
) -> Result<Option<Value>, String> {
    let path = if portato {
        "https://api.betterlyrics.org/qq/getLyrics"
    } else {
        "https://api.betterlyrics.org/getLyrics"
    };
    let params = [
        ("s", q.title.to_string()),
        ("a", q.artist.to_string()),
        ("al", q.album.to_string()),
        ("d", q.duration_seconds.round().to_string()),
    ];
    let endpoint = url(path, &params)?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    let raw = text(
        &body,
        if portato {
            &["qrc", "lyrics", "ttml"]
        } else {
            &["ttml", "lyrics"]
        },
    );
    let Some(lyrics) = raw.filter(|lyrics| !lyrics.trim().is_empty()) else {
        return Ok(None);
    };
    // Neither endpoint documents independent track metadata in the response.
    // Never turn the request parameters into claimed source metadata. These
    // endpoints remain wired for a future metadata-bearing response, but do not
    // accept a result that cannot be matched independently to the playing track.
    let metadata = extract_ttml_metadata(lyrics);
    let Some(check) = ttml_match(q, &metadata, lyrics) else {
        return Ok(None);
    };
    let source = if portato {
        "BetterLyrics Portato"
    } else {
        "BetterLyrics"
    };
    let format = if portato { "qrc" } else { "ttml" };
    let href = "https://docs.betterlyrics.org/";
    Ok(Some(result(
        source,
        href,
        format,
        lyrics.to_string(),
        &check,
        (&["title"], &["artist"], &["duration"]),
    )))
}

fn extract_ttml_metadata(xml: &str) -> Value {
    fn value(xml: &str, tags: &[&str]) -> Option<String> {
        for tag in tags {
            let open = format!("<{tag}");
            let Some(start) = xml.find(&open) else {
                continue;
            };
            let Some(relative_content_start) = xml[start..].find('>') else {
                continue;
            };
            let content_start = relative_content_start + start + 1;
            let close = format!("</{tag}>");
            let Some(relative_content_end) = xml[content_start..].find(&close) else {
                continue;
            };
            let content_end = relative_content_end + content_start;
            let value = xml[content_start..content_end].trim();
            if !value.is_empty() {
                return Some(value.to_string());
            }
        }
        None
    }
    json!({
        "title": value(xml, &["ttm:title", "dc:title", "title"]),
        "artist": value(xml, &["ttm:name", "dc:creator", "creator", "artist"]),
        "duration": value(xml, &["meta name=\"duration\" content=\""]),
    })
}

async fn lyrics_plus(client: &Client, q: &TrackQuery<'_>) -> Result<Option<Value>, String> {
    let params = [
        ("title", q.title.to_string()),
        ("artist", q.artist.to_string()),
        ("album", q.album.to_string()),
        ("duration", q.duration_seconds.to_string()),
        ("isrc", q.isrc.unwrap_or("").to_string()),
    ];
    let endpoint = url("https://lyricsplus.prjktla.my.id/v2/lyrics/get", &params)?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    let metadata = body
        .get("metadata")
        .or_else(|| {
            body.get("processingTime")
                .and_then(|p| p.get("selectedSongMetadata"))
        })
        .unwrap_or(&body);
    if !candidate_matches(
        q,
        metadata,
        &["title", "trackName"],
        &["artist", "artistName"],
        &["duration", "totalDuration"],
    ) {
        return Ok(None);
    }
    let Some(lyrics) = body.get("lyrics").and_then(Value::as_array) else {
        return Ok(None);
    };
    if lyrics.is_empty() {
        return Ok(None);
    }
    let lyrics_text = serde_json::to_string(lyrics).map_err(|error| error.to_string())?;
    Ok(Some(result(
        "LyricsPlus",
        "https://lyricsplus.prjktla.my.id",
        "lyricsplus-v2",
        lyrics_text,
        metadata,
        (
            &["title", "trackName"],
            &["artist", "artistName"],
            &["duration", "totalDuration"],
        ),
    )))
}

async fn unison(client: &Client, q: &TrackQuery<'_>) -> Result<Option<Value>, String> {
    let params = if let Some(isrc) = q.isrc {
        vec![
            ("isrc", isrc.to_string()),
            ("song", q.title.to_string()),
            ("artist", q.artist.to_string()),
        ]
    } else {
        vec![
            ("song", q.title.to_string()),
            ("artist", q.artist.to_string()),
            ("duration", q.duration_seconds.to_string()),
        ]
    };
    let endpoint = url("https://unison.betterlyrics.org/lyrics", &params)?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Ok(None);
    }
    let Some(data) = body.get("data") else {
        return Ok(None);
    };
    if !candidate_matches(q, data, &["song"], &["artist"], &["duration"]) {
        return Ok(None);
    }
    let Some(lyrics) = text(data, &["lyrics"]) else {
        return Ok(None);
    };
    let format = text(data, &["format"]).unwrap_or("plain");
    let video_id = text(data, &["videoId"]).unwrap_or("");
    let href = if video_id.is_empty() {
        "https://unison.betterlyrics.org/".to_string()
    } else {
        format!("https://unison.betterlyrics.org/song/{video_id}")
    };
    let mut item = result(
        "Unison",
        &href,
        format,
        lyrics.to_string(),
        data,
        (&["song"], &["artist"], &["duration"]),
    );
    item["submitterName"] = data
        .pointer("/submitter/displayName")
        .cloned()
        .unwrap_or(Value::Null);
    item["submitterHref"] = data
        .pointer("/submitter/keyId")
        .and_then(Value::as_str)
        .map(|id| Value::String(format!("https://unison.betterlyrics.org/curator/{id}")))
        .unwrap_or(Value::Null);
    Ok(Some(item))
}

fn best_lrclib_hit<'a>(q: &TrackQuery<'_>, candidates: &'a [Value]) -> Option<&'a Value> {
    let rank = |candidate: &Value| {
        let (isrc, delta) = candidate_score(q, candidate, &["duration"]);
        let penalty = if text(candidate, &["syncedLyrics"]).is_some() {
            0.0
        } else {
            SYNCED_PREFERENCE_SECONDS
        };
        (isrc, delta + penalty)
    };
    candidates
        .iter()
        .filter(|candidate| {
            // An instrumental or empty record must not shadow one with words.
            text(candidate, &["syncedLyrics", "plainLyrics"]).is_some()
                && candidate_matches(
                    q,
                    candidate,
                    &["trackName", "name"],
                    &["artistName"],
                    &["duration"],
                )
        })
        .min_by(|left, right| {
            let (left, right) = (rank(left), rank(right));
            left.0.cmp(&right.0).then(left.1.total_cmp(&right.1))
        })
}

const SYNCED_DURATION_TOLERANCE_SECONDS: f64 = 15.0;

fn strip_lrc_timestamps(lyrics: &str) -> String {
    lyrics
        .lines()
        .map(|line| {
            let mut text = line;
            while let Some(after_open) = text.strip_prefix('[') {
                let Some((timestamp, rest)) = after_open.split_once(']') else {
                    break;
                };
                let valid = timestamp.split_once(':').is_some_and(|(minutes, seconds)| {
                    !minutes.is_empty()
                        && minutes.bytes().all(|byte| byte.is_ascii_digit())
                        && seconds
                            .split_once('.')
                            .map_or(seconds, |(whole, _)| whole)
                            .bytes()
                            .all(|byte| byte.is_ascii_digit())
                });
                if !valid {
                    break;
                }
                text = rest;
            }
            text.trim()
        })
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn lrclib_lyrics(q: &TrackQuery<'_>, hit: &Value) -> Option<(&'static str, String)> {
    let synced = text(hit, &["syncedLyrics"]);
    let plain = text(hit, &["plainLyrics"]);
    let duration_delta =
        number(hit, &["duration"]).map(|duration| (duration - q.duration_seconds).abs());
    if let Some(synced) = synced {
        if duration_delta.is_some_and(|delta| delta > SYNCED_DURATION_TOLERANCE_SECONDS) {
            let lyrics = plain
                .map(str::to_string)
                .unwrap_or_else(|| strip_lrc_timestamps(synced));
            return (!lyrics.trim().is_empty()).then_some(("plain", lyrics));
        }
        return Some(("lrc", synced.to_string()));
    }
    plain.map(|lyrics| ("plain", lyrics.to_string()))
}

async fn lrclib(client: &Client, q: &TrackQuery<'_>) -> Result<Option<Value>, String> {
    let endpoint = url(
        "https://lrclib.net/api/search",
        &[
            // The search filters on these: a suffix or a second credit sent here
            // hides the plain record before the comparison below can see it.
            ("track_name", strip_title(q.title)),
            (
                "artist_name",
                first_artist(q.artist, q.primary_artist).to_string(),
            ),
        ],
    )?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    let Some(candidates) = body.as_array() else {
        return Ok(None);
    };
    let Some(hit) = best_lrclib_hit(q, candidates) else {
        return Ok(None);
    };

    let (format, lyrics) = lrclib_lyrics(q, hit)
        .ok_or_else(|| "LRCLIB returned lyrics without usable text".to_string())?;
    Ok(Some(result(
        "LRCLIB",
        "https://lrclib.net/",
        format,
        lyrics.to_string(),
        hit,
        (&["trackName", "name"], &["artistName"], &["duration"]),
    )))
}

pub async fn fetch(provider: &str, query: TrackQuery<'_>) -> Result<Option<Value>, String> {
    let timeout = provider_timeout(provider);
    let client = client(timeout)?;
    let work = async {
        match provider {
            "lrc.red" => lrc_red(&client, &query).await,
            "BiniLyrics" => bini(&client, &query).await,
            "BetterLyrics" => better_lyrics(&client, &query, false).await,
            "BetterLyrics Portato" => better_lyrics(&client, &query, true).await,
            "LyricsPlus" => lyrics_plus(&client, &query).await,
            "Unison" => unison(&client, &query).await,
            // KuGou is omitted: the verified HTTPS search paths failed to provide matchable candidates.
            "LRCLIB" => lrclib(&client, &query).await,
            // Genius is intentionally absent: its official API requires OAuth and
            // commercial-use licensing. Add only after credentials/license exist.
            _ => Ok(None),
        }
    };
    let outcome = tokio::time::timeout(timeout, work)
        .await
        .map_err(|_| format!("{provider} timed out"))??;
    if let Some(found) = outcome.as_ref() {
        let source = found
            .get("source")
            .and_then(Value::as_str)
            .unwrap_or(provider);
        eprintln!("Cassette lyrics source answered: {source}");
    }
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query<'a>(title: &'a str, artist: &'a str, duration_seconds: f64) -> TrackQuery<'a> {
        TrackQuery {
            title,
            artist,
            primary_artist: None,
            album: "",
            duration_seconds,
            isrc: None,
        }
    }

    fn candidate(title: &str, artist: &str, duration: f64) -> Value {
        json!({
            "title": title,
            "artist": artist,
            "duration": duration
        })
    }

    fn matches(title: &str, artist: &str, duration: f64, wanted: &TrackQuery<'_>) -> bool {
        candidate_matches(
            wanted,
            &candidate(title, artist, duration),
            &["title"],
            &["artist"],
            &["duration"],
        )
    }

    #[test]
    fn exact_title_artist_and_duration_match() {
        let wanted = query("Creep", "Radiohead", 238.0);
        assert!(matches("Creep", "Radiohead", 238.0, &wanted));
    }

    #[test]
    fn remastered_year_suffix_matches_plain_title() {
        let wanted = query("Creep", "Radiohead", 238.0);
        assert!(matches(
            "Creep - Remastered 2011",
            "Radiohead",
            238.0,
            &wanted
        ));
    }

    #[test]
    fn featured_artist_segment_is_ignored() {
        let wanted = query("Creep", "Radiohead", 238.0);
        assert!(matches(
            "Creep",
            "Radiohead feat. Thom Yorke",
            238.0,
            &wanted
        ));
    }

    #[test]
    fn duration_difference_does_not_veto_match() {
        let wanted = query("Creep", "Radiohead", 238.0);
        assert!(matches("Creep", "Radiohead", 244.0, &wanted));
    }

    #[test]
    fn different_song_does_not_match() {
        let wanted = query("Creep", "Radiohead", 238.0);
        assert!(!matches("Karma Police", "Radiohead", 238.0, &wanted));
    }

    #[test]
    fn version_and_feature_text_is_stripped() {
        for title in [
            "Creep - 2011 Remaster",
            "Creep (2011 Remaster)",
            "Creep - Remastered 2011",
            "Creep (1993)",
            "Creep [Live at Reading]",
            "Creep (feat. Someone)",
            "Creep (feat. Someone) - Radio Edit",
            "Creep feat. Someone",
        ] {
            assert_eq!(core_title(title), "creep", "{title}");
        }
    }

    #[test]
    fn names_that_look_like_suffixes_are_kept() {
        for title in [
            "6 ft Under",
            "A Feat of Strength",
            "Song - Live and Let Die",
            "Song (Mono No Aware)",
            "Song feat. Someone - Remix",
            "(2012)",
        ] {
            assert_eq!(core_title(title), norm(title), "{title}");
        }
        assert_ne!(core_title("?"), core_title("!"));
    }

    #[test]
    fn a_comma_inside_the_first_artists_name_is_kept() {
        let mut wanted = query("Creep", "Tyler, The Creator, Frank Ocean", 238.0);
        wanted.primary_artist = Some("Tyler, The Creator");
        assert!(artist_matches(&wanted, "Tyler, The Creator"));
        assert!(artist_matches(&wanted, "Tyler, The Creator, Frank Ocean"));
        assert!(!artist_matches(&wanted, "Tyler"));
        assert_eq!(
            first_artist(wanted.artist, wanted.primary_artist),
            "Tyler, The Creator"
        );
    }

    #[test]
    fn lrclib_skips_empty_records_and_prefers_synced_when_close() {
        let wanted = query("Creep", "Radiohead", 238.0);
        let record = |duration: f64, synced: Option<&str>, plain: Option<&str>| {
            json!({
                "trackName": "Creep",
                "artistName": "Radiohead",
                "duration": duration,
                "syncedLyrics": synced,
                "plainLyrics": plain,
            })
        };
        let records = [
            record(238.0, None, None),
            record(238.0, None, Some("words")),
            record(239.0, Some("[00:01.00]words"), None),
        ];
        assert_eq!(best_lrclib_hit(&wanted, &records), Some(&records[2]));
    }

    #[test]
    fn only_lrclib_gets_the_longer_timeout() {
        assert_eq!(provider_timeout("LRCLIB"), Duration::from_secs(6));
        assert_eq!(provider_timeout("lrc.red"), Duration::from_secs(3));
        assert_eq!(provider_timeout("Unison"), Duration::from_secs(3));
    }

    fn lrclib_candidate(duration: f64, isrc: Option<&str>, title: &str) -> Value {
        json!({
            "trackName": title,
            "artistName": "Radiohead",
            "duration": duration,
            "isrc": isrc,
            "syncedLyrics": "[00:01.00]timed words",
            "plainLyrics": "plain words"
        })
    }

    #[test]
    fn lrclib_prefers_the_matching_isrc_before_duration() {
        let mut wanted = query("Creep", "Radiohead", 238.0);
        wanted.isrc = Some("GBAYE0000001");
        let without_isrc = lrclib_candidate(238.0, None, "Creep");
        let with_isrc = lrclib_candidate(260.0, Some("GBAYE0000001"), "Creep");
        let records = [without_isrc, with_isrc.clone()];

        assert_eq!(best_lrclib_hit(&wanted, &records), Some(&with_isrc));
    }

    #[test]
    fn lrclib_uses_duration_to_rank_candidates_without_isrc() {
        let wanted = query("Creep", "Radiohead", 238.0);
        let farther = lrclib_candidate(260.0, None, "Creep");
        let closer = lrclib_candidate(239.0, None, "Creep");
        let records = [farther, closer.clone()];

        assert_eq!(best_lrclib_hit(&wanted, &records), Some(&closer));
    }

    #[test]
    fn lrclib_duration_ranking_is_not_limited_by_the_old_five_second_gate() {
        let wanted = query("Creep", "Radiohead", 238.0);
        let farther = lrclib_candidate(270.0, None, "Creep");
        let closer = lrclib_candidate(246.0, None, "Creep");
        let records = [farther, closer.clone()];

        assert_eq!(best_lrclib_hit(&wanted, &records), Some(&closer));
    }

    #[test]
    fn lrclib_never_selects_a_nonmatching_candidate_for_its_duration() {
        let wanted = query("Creep", "Radiohead", 238.0);
        let exact_but_wrong = lrclib_candidate(238.0, None, "Karma Police");
        let matching = lrclib_candidate(250.0, None, "Creep");
        let records = [exact_but_wrong, matching.clone()];

        assert_eq!(best_lrclib_hit(&wanted, &records), Some(&matching));
    }

    #[test]
    fn lrclib_drops_timing_when_the_candidate_duration_is_over_fifteen_seconds_off() {
        let wanted = query("Creep", "Radiohead", 238.0);
        let candidate = lrclib_candidate(254.0, None, "Creep");

        assert_eq!(
            lrclib_lyrics(&wanted, &candidate),
            Some(("plain", "plain words".to_string()))
        );
    }

    #[test]
    fn lrclib_strips_timestamps_when_only_synced_text_is_available() {
        assert_eq!(
            strip_lrc_timestamps("[00:01.00]First line\n[00:02.50]Second line"),
            "First line\nSecond line"
        );
    }

    fn ttml_query<'a>() -> TrackQuery<'a> {
        TrackQuery {
            title: "Creep",
            artist: "Radiohead",
            album: "",
            duration_seconds: 238.0,
            isrc: None,
            primary_artist: None,
        }
    }

    const APPLE_TTML: &str = r#"<tt xmlns="http://www.w3.org/ns/ttml"><body><div begin="0s" end="236.5s"><p begin="0s" end="3.2s"><span begin="0s" end="1.6s">مرحبا</span><span begin="1.6s" end="3.2s">بالعالم</span></p><p begin="234s" end="238s"><span begin="234s" end="238s">آخر</span></p></div></body></tt>"#;

    #[test]
    fn ttml_with_timed_lines_and_no_title_or_artist_is_accepted() {
        let query = ttml_query();
        let metadata = extract_ttml_metadata(APPLE_TTML);
        // The metadata object always has the keys; what matters is that it has no values.
        assert!(metadata.get("title").and_then(Value::as_str).is_none());
        assert!(metadata.get("artist").and_then(Value::as_str).is_none());
        let accepted = ttml_match(&query, &metadata, APPLE_TTML).expect("accepted");
        assert_eq!(
            accepted.get("duration").and_then(Value::as_f64),
            Some(238.0)
        );
        assert!(accepted.get("title").is_none() || accepted.get("title") == Some(&Value::Null));
    }

    #[test]
    fn ttml_with_timed_lines_but_no_duration_is_rejected() {
        let query = ttml_query();
        let undated =
            r#"<tt><body><div><p begin="0s"><span begin="0s">words</span></p></div></body></tt>"#;
        assert!(ttml_match(&query, &extract_ttml_metadata(undated), undated).is_none());
    }

    #[test]
    fn ttml_with_no_timed_lyrics_is_still_rejected() {
        let query = ttml_query();
        let untimed = r#"<tt><body><div><p>words with no timing</p></div></body></tt>"#;
        assert!(ttml_match(&query, &extract_ttml_metadata(untimed), untimed).is_none());
        assert!(ttml_match(&query, &extract_ttml_metadata(""), "").is_none());
    }

    #[test]
    fn ttml_that_names_another_track_is_still_rejected() {
        let query = ttml_query();
        let other = r#"<tt><head><metadata><ttm:title>Karma Police</ttm:title><ttm:name>Radiohead</ttm:name></metadata></head><body><div><p begin="0s" end="2s">words</p></div></body></tt>"#;
        assert!(ttml_match(&query, &extract_ttml_metadata(other), other).is_none());
    }
}
