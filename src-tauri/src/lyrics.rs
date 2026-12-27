use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::time::Duration;

const USER_AGENT: &str = "Cassette/0.2.2 (https://github.com/eyadmkv/cassette; 108591924+eyadmkv@users.noreply.github.com)";
const PROVIDER_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Clone, Debug)]
pub struct TrackQuery<'a> {
    pub title: &'a str,
    pub artist: &'a str,
    pub album: &'a str,
    pub duration_seconds: f64,
    pub isrc: Option<&'a str>,
}

fn client() -> Result<Client, String> {
    Client::builder()
        .user_agent(USER_AGENT)
        .timeout(PROVIDER_TIMEOUT)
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
    value
        .chars()
        .flat_map(char::to_lowercase)
        .map(|ch| if ch.is_alphanumeric() { ch } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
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
    duration_keys: &[&str],
) -> bool {
    let Some(title) = text(candidate, title_keys) else {
        return false;
    };
    let Some(artist) = text(candidate, artist_keys) else {
        return false;
    };
    if norm(title) != norm(query.title)
        || norm(artist) != norm(query.artist)
        || !isrc_matches(query, candidate)
    {
        return false;
    }
    if let Some(duration) = number(candidate, duration_keys) {
        (duration - query.duration_seconds).abs() <= 5.0
    } else {
        query.isrc.is_some() && text(candidate, &["isrc", "ISRC"]).is_some()
    }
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
        .find(|hit| candidate_matches(q, hit, &["title"], &["artist"], &["duration"]))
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
        .find(|hit| candidate_matches(q, hit, &["track_name"], &["artist_name"], &["duration"]))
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
    let Some(meta_title) = metadata.get("title").and_then(Value::as_str) else {
        return Ok(None);
    };
    let Some(meta_artist) = metadata.get("artist").and_then(Value::as_str) else {
        return Ok(None);
    };
    let check =
        json!({"title": meta_title, "artist": meta_artist, "duration": metadata.get("duration")});
    if !candidate_matches(q, &check, &["title"], &["artist"], &["duration"]) {
        return Ok(None);
    }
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

async fn lrclib(client: &Client, q: &TrackQuery<'_>) -> Result<Option<Value>, String> {
    let endpoint = url(
        "https://lrclib.net/api/get",
        &[
            ("track_name", q.title.to_string()),
            ("artist_name", q.artist.to_string()),
            ("album_name", q.album.to_string()),
            ("duration", q.duration_seconds.round().to_string()),
        ],
    )?;
    let Some(body) = get_json(client, endpoint).await? else {
        return Ok(None);
    };
    if !candidate_matches(
        q,
        &body,
        &["trackName", "name"],
        &["artistName"],
        &["duration"],
    ) {
        return Ok(None);
    }
    let format = if text(&body, &["syncedLyrics"]).is_some() {
        "lrc"
    } else {
        "plain"
    };
    let Some(lyrics) = text(
        &body,
        if format == "lrc" {
            &["syncedLyrics"]
        } else {
            &["plainLyrics"]
        },
    ) else {
        return Ok(None);
    };
    Ok(Some(result(
        "LRCLIB",
        "https://lrclib.net/",
        format,
        lyrics.to_string(),
        &body,
        (&["trackName", "name"], &["artistName"], &["duration"]),
    )))
}

pub async fn fetch(provider: &str, query: TrackQuery<'_>) -> Result<Option<Value>, String> {
    let client = client()?;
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
    let outcome = tokio::time::timeout(PROVIDER_TIMEOUT, work)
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
